import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { CommanderError } from 'commander';
import { createStaffClient, staffOrigin } from './access';
import { OpsError, parseCommand, type ShowCreate, type WriteCommand } from './arguments';
import { artworkUpload } from './artwork';
import { endPreorder, findItems, putItemOnSale, readPricedItem, setPrice, showItem } from './items';
import { addReleaseGalleryImage } from './release-gallery';
import { createShow, readShowFile } from './shows';
import { setStock, setUpDistro } from './staff-operations';

async function ask(question: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await terminal.question(question, { signal: AbortSignal.timeout(120_000) });
  } catch {
    return '';
  } finally {
    terminal.close();
  }
}

type PlannedWrite =
  Exclude<WriteCommand, ShowCreate> | (ShowCreate & { show: Awaited<ReturnType<typeof readShowFile>> });

function printJson(value: object): string {
  return JSON.stringify(value, null, 2)
    .replace(
      /\b(?:cs_(?:test_|live_)?|pi_|pm_|ch_|price_|prod_|cus_|sk_(?:test_|live_)|rk_(?:test_|live_))[A-Za-z0-9]{8,}\b/g,
      '[redacted]',
    )
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[redacted]')
    .replace(
      /[\u007f-\u009f\u2028\u2029\p{Bidi_Control}]/gu,
      (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
}

function writePlan(
  command: PlannedWrite,
  operationId: string,
  priceReview?: Awaited<ReturnType<typeof readPricedItem>>,
): string {
  const { apply, confirmLive, yes, env, ...intent } = command;
  let details: object = intent;
  if (intent.action === 'stock set') {
    details = {
      ...intent,
      onlineCopies: 'Physical copies minus copies already sold and awaiting shipment, minimum zero.',
    };
  } else if (intent.action === 'distro create' || intent.action === 'distro setup') {
    details = { ...intent, price: `EUR ${(intent.price / 100).toFixed(2)}` };
  } else if (intent.action === 'price set') {
    const { price, ...target } = intent;
    details = {
      ...target,
      previousPrice: priceReview?.previousPrice ?? null,
      newPrice: `EUR ${(price / 100).toFixed(2)}`,
      expectedRevision: priceReview?.publication.expectedRevision,
      publish: priceReview && priceReview.publication.availability === 'published',
    };
  }
  return printJson({
    mode: apply ? 'apply' : 'dry run',
    env,
    origin: staffOrigin(env),
    operationId,
    confirmLive,
    confirmation: apply && yes ? '--yes' : 'typed',
    ...details,
  });
}

export async function runOps(
  args: string[],
  {
    clientFor = createStaffClient,
    report = console.log,
    reportError = console.error,
    interactive = !!(process.stdin.isTTY && process.stdout.isTTY),
    prompt = ask,
  } = {},
): Promise<number> {
  try {
    const command = parseCommand(args, {
      writeOut: (output) => report(output.trimEnd()),
      writeErr: (output) => reportError(output.trimEnd()),
    });
    if (command.action === 'login') {
      report(`Complete ${command.env.toUpperCase()} Access sign-in in the browser cloudflared opens.`);
      await clientFor(command.env).login();
      report(`Access login completed for ${command.env.toUpperCase()}.`);
      return 0;
    }
    if (command.action === 'whoami') {
      report(`${command.env.toUpperCase()} operator ${await clientFor(command.env).whoami()}.`);
      return 0;
    }
    if (command.action === 'item find' || command.action === 'item show') {
      const client = clientFor(command.env);
      report(
        printJson(
          command.action === 'item find'
            ? await findItems(client, command.query)
            : await showItem(client, command.variant),
        ),
      );
      return 0;
    }

    const operationId = randomUUID();
    const write = command.action === 'show create' ? { ...command, show: await readShowFile(command.file) } : command;
    if (command.apply && command.env === 'prd' && !command.confirmLive) {
      report(writePlan(write, operationId));
      throw new OpsError('Applying to PRD requires --confirm-live.');
    }
    if (command.apply && !command.yes && !interactive) {
      report(writePlan(write, operationId));
      throw new OpsError('Applying requires an interactive terminal.');
    }
    const priceClient = write.action === 'price set' ? clientFor(write.env) : undefined;
    const priceReview =
      write.action === 'price set' && priceClient ? await readPricedItem(priceClient, write.variant) : undefined;
    report(writePlan(write, operationId, priceReview));
    const artworkPath =
      write.action === 'show create'
        ? write.poster
        : write.action === 'distro create' || write.action === 'release gallery add'
          ? write.image
          : undefined;
    const artwork = artworkPath ? await artworkUpload(artworkPath) : undefined;
    if (!command.apply) return 0;

    const confirmation = command.env.toUpperCase();
    if (!command.yes && (await prompt(`Type ${confirmation} to apply: `)) !== confirmation) {
      throw new OpsError('Confirmation did not match. Write cancelled.');
    }
    const client = priceClient ?? clientFor(command.env);
    let completed: boolean;
    switch (write.action) {
      case 'show create':
        if (!artwork) throw new OpsError('A poster is required.');
        completed = await createShow(client, write.show, artwork, write.publish, operationId, report);
        break;
      case 'release gallery add':
        if (!artwork) throw new OpsError('A gallery image is required.');
        completed = await addReleaseGalleryImage(client, write, artwork, operationId, report);
        break;
      case 'stock set':
        completed = await setStock(client, write, operationId, report);
        break;
      case 'price set':
        if (!priceReview) throw new OpsError('The current price must be reviewed.');
        completed = await setPrice(client, write, priceReview, operationId, report);
        break;
      case 'preorder end':
        completed = await endPreorder(client, write.variant, report);
        break;
      case 'item publish':
        completed = await putItemOnSale(client, write, operationId, report);
        break;
      case 'distro create':
      case 'distro setup':
        completed = await setUpDistro(client, write, artwork, operationId, report);
        break;
    }
    return completed ? 0 : 1;
  } catch (error) {
    if (error instanceof CommanderError) return error.exitCode;
    reportError(error instanceof OpsError ? error.message : 'Operator command failed.');
    return 1;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  void runOps(process.argv.slice(2)).then((exitCode) => {
    process.exitCode = exitCode;
  });
}
