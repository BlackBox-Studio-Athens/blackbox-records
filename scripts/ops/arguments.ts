import { DISTRO_GROUP_VALUES, type DistroGroupName } from '@blackbox/content-model';
import { Argument, Command, Option, type OutputConfiguration } from 'commander';

export class OpsError extends Error {}

const environments = ['uat', 'prd'] as const;
export type OperatorEnvironment = (typeof environments)[number];
export type EuroMinor = number & { readonly unit: 'EuroMinor' };
export type Copies = number & { readonly unit: 'Copies' };
export type CmsId = string & { readonly kind: 'CmsId' };
export type VariantId = string & { readonly kind: 'VariantId' };
export type ReleaseSlug = string & { readonly kind: 'ReleaseSlug' };

export const cmsIdPattern = /^[A-Za-z0-9_-]{1,128}$/;
export const variantIdPattern = /^variant_[A-Za-z0-9_-]+$/;
const releaseSlugPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const unsafeQueryText = /[\p{Cc}\p{Bidi_Control}]/u;

export function validSearchQuery(value: string) {
  return value.trim().length > 0 && value.length <= 200 && !unsafeQueryText.test(value);
}

export function environmentOf(value: unknown): OperatorEnvironment {
  if (value === 'uat' || value === 'prd') return value;
  throw new OpsError('Choose --env uat or --env prd.');
}

function euroMinorOf(value: string): EuroMinor {
  if (!/^\d{1,6}(?:[.,]\d{1,2})?$/.test(value)) {
    throw new OpsError('--price must be a positive EUR amount with up to two decimal places.');
  }
  const [whole, fraction = ''] = value.split(/[.,]/);
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (amount === 0) throw new OpsError('--price must be at least EUR 0.01.');
  return amount as EuroMinor;
}

function copiesOf(value: string): Copies {
  const copies = Number(value);
  if (!/^\d+$/.test(value) || copies > 2_147_483_647) {
    throw new OpsError('--copies must be a whole number from 0 to 2147483647.');
  }
  return copies as Copies;
}

export function cmsIdOf(value: unknown): CmsId {
  if (typeof value === 'string' && cmsIdPattern.test(value)) return value as CmsId;
  throw new OpsError('Use a valid CMS record or media ID.');
}

export function variantIdOf(value: unknown): VariantId {
  if (typeof value === 'string' && variantIdPattern.test(value) && value.length <= 256) return value as VariantId;
  throw new OpsError('Use a valid variant ID (variant_…).');
}

export function distroFormatOf(value: unknown): DistroGroupName {
  const format = DISTRO_GROUP_VALUES.find((candidate) => candidate === value);
  if (!format) throw new OpsError(`Choose a supported Distro format: ${DISTRO_GROUP_VALUES.join(', ')}.`);
  return format;
}

type WriteOptions = { env: OperatorEnvironment; apply: boolean; confirmLive: boolean; yes: boolean };
type DistroOptions = WriteOptions & { price: EuroMinor; copies: Copies; publish: boolean };
export type DistroCreate = DistroOptions & {
  action: 'distro create';
  title: string;
  artist: string;
  format: DistroGroupName;
  image: string;
  alt: string;
  summary: string;
  condition: 'new' | 'used';
};
export type DistroSetup = DistroOptions & { action: 'distro setup'; id: CmsId };
export type StockSet = WriteOptions & { action: 'stock set'; variant: VariantId; copies: Copies };
export type ShowCreate = WriteOptions & { action: 'show create'; file: string; poster: string; publish: boolean };
export type PriceSet = WriteOptions & { action: 'price set'; variant: VariantId; price: EuroMinor };
export type PreorderEnd = WriteOptions & { action: 'preorder end'; variant: VariantId };
export type ItemPublish = WriteOptions & { action: 'item publish'; variant: VariantId; clearComingSoon: boolean };
export type GalleryAdd = WriteOptions & {
  action: 'release gallery add';
  release: { id: CmsId } | { slug: ReleaseSlug };
  image: string;
  alt: string;
  publish: boolean;
};
export type WriteCommand =
  DistroCreate | DistroSetup | StockSet | ShowCreate | PriceSet | PreorderEnd | ItemPublish | GalleryAdd;
type OpsCommand =
  | WriteCommand
  | { action: 'login'; env: OperatorEnvironment }
  | { action: 'whoami'; env: OperatorEnvironment }
  | { action: 'item find'; env: OperatorEnvironment; query: string }
  | { action: 'item show'; env: OperatorEnvironment; variant: VariantId };

function required(value: unknown, flag: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new OpsError(`--${flag} is required.`);
  return value;
}

function writeFlags(values: Record<string, unknown>): WriteOptions {
  return {
    env: environmentOf(values.env),
    apply: values.apply === true,
    confirmLive: values.confirmLive === true,
    yes: values.yes === true,
  };
}

function distroFlags(values: Record<string, unknown>): DistroOptions {
  return {
    ...writeFlags(values),
    price: euroMinorOf(required(values.price, 'price').trim()),
    copies: copiesOf(required(values.copies, 'copies')),
    publish: values.publish === true,
  };
}

function environmentOption(): Option {
  return new Option('--env <uat|prd>', 'Staff environment.').choices(environments).makeOptionMandatory();
}

function variantOptions(command: Command) {
  return command.addOption(environmentOption()).requiredOption('--variant <id>', 'Variant ID.');
}

function releaseTarget(values: Record<string, unknown>): GalleryAdd['release'] {
  if (values.id !== undefined) {
    if (values.slug !== undefined) throw new OpsError('Choose one of --id or --slug.');
    return { id: cmsIdOf(values.id) };
  }
  const slug = required(values.slug, 'slug');
  if (!releaseSlugPattern.test(slug)) throw new OpsError('Use a valid Release slug.');
  return { slug: slug as ReleaseSlug };
}

function confirmationOptions(command: Command): Command {
  return command
    .option('--apply', 'Apply the write. Without this flag, show a dry-run plan.')
    .option('--yes', 'Skip typed confirmation and the terminal requirement when applying.')
    .option('--confirm-live', 'Required when applying to PRD.');
}

function writeOptions(command: Command): Command {
  return confirmationOptions(
    command.addOption(environmentOption()).requiredOption('--copies <n>', 'Physical copies, from 0 to 2147483647.'),
  );
}

function distroOptions(command: Command): Command {
  return writeOptions(command)
    .requiredOption('--price <EUR>', 'Positive EUR amount with up to two decimal places.')
    .option('--publish', 'Request shop publication after setup completes.');
}

export function parseCommand(
  args: string[],
  output: OutputConfiguration = { writeOut: () => {}, writeErr: () => {} },
): OpsCommand {
  let command: OpsCommand | undefined;
  const program = new Command()
    .name('pnpm ops')
    .description('Run Staff operations for UAT or PRD.')
    .configureOutput(output)
    .exitOverride();

  program
    .command('login')
    .description('Sign in to Staff Access through cloudflared.')
    .addArgument(new Argument('<uat|prd>', 'Staff environment.').choices(environments))
    .action((env: string) => {
      command = { action: 'login', env: environmentOf(env) };
    });
  const whoami = program
    .command('whoami')
    .description('Check the verified Staff identity.')
    .addOption(environmentOption())
    .action((values: Record<string, unknown>) => {
      command = { action: 'whoami', env: environmentOf(values.env) };
    });

  const distro = program.command('distro').description('Set up Distro items.');
  const create = distroOptions(distro.command('create').description('Create a Distro item and set up its commerce.'))
    .requiredOption('--title <title>', 'Release title.')
    .requiredOption('--artist <artist>', 'Artist or label.')
    .requiredOption('--format <format>', `Distro format (${DISTRO_GROUP_VALUES.join(', ')}).`)
    .requiredOption('--image <file>', 'Path to the artwork file.')
    .requiredOption('--alt <text>', 'Artwork alternative text.')
    .requiredOption('--summary <text>', 'Item description.')
    .addOption(new Option('--condition <new|used>', 'Item condition.').choices(['new', 'used']).makeOptionMandatory())
    .action((values: Record<string, unknown>) => {
      const condition = values.condition;
      if (condition !== 'new' && condition !== 'used')
        throw new OpsError('Choose --condition new or --condition used.');
      command = {
        action: 'distro create',
        ...distroFlags(values),
        title: required(values.title, 'title').trim(),
        artist: required(values.artist, 'artist').trim(),
        format: distroFormatOf(values.format),
        image: required(values.image, 'image'),
        alt: required(values.alt, 'alt').trim(),
        summary: required(values.summary, 'summary').trim(),
        condition,
      };
    });
  const setup = distroOptions(distro.command('setup').description('Set up commerce for an existing Distro item.'))
    .requiredOption('--id <id>', 'CMS record ID.')
    .action((values: Record<string, unknown>) => {
      command = { action: 'distro setup', ...distroFlags(values), id: cmsIdOf(values.id) };
    });

  const stock = program.command('stock').description('Record stock counts.');
  const set = writeOptions(stock.command('set').description('Record the physical count for a variant.'))
    .requiredOption('--variant <id>', 'Variant ID.')
    .action((values: Record<string, unknown>) => {
      command = {
        action: 'stock set',
        ...writeFlags(values),
        variant: variantIdOf(values.variant),
        copies: copiesOf(required(values.copies, 'copies')),
      };
    });

  const show = program.command('show').description('Add live Shows to Staff.');
  const createShow = confirmationOptions(show.command('create').description('Create a Show draft.'))
    .addArgument(new Argument('<uat|prd>', 'Staff environment.').choices(environments))
    .requiredOption('--file <path>', 'Path to the Show JSON file.')
    .requiredOption('--poster <path>', 'Path to the poster image.')
    .option('--publish', 'Request Content Publication after saving the draft.')
    .action((env: string, values: Record<string, unknown>) => {
      command = {
        action: 'show create',
        ...writeFlags({ ...values, env }),
        file: required(values.file, 'file'),
        poster: required(values.poster, 'poster'),
        publish: values.publish === true,
      };
    });

  const item = program.command('item').description('Inspect and publish existing items.');
  const find = item
    .command('find')
    .description('Search Staff inventory.')
    .addOption(environmentOption())
    .requiredOption('--q <text>', 'Inventory search text.')
    .action((values: Record<string, unknown>) => {
      const query = required(values.q, 'q').trim();
      if (!validSearchQuery(query)) throw new OpsError('--q must be up to 200 characters of search text.');
      command = { action: 'item find', env: environmentOf(values.env), query };
    });
  const showItem = variantOptions(
    item.command('show').description('Read stock, price, publication and stock history.'),
  ).action((values: Record<string, unknown>) => {
    command = { action: 'item show', env: environmentOf(values.env), variant: variantIdOf(values.variant) };
  });
  const publishItem = confirmationOptions(variantOptions(item.command('publish').description('Publish a priced item.')))
    .option('--clear-coming-soon', 'Set the zero-stock state to Sold Out after copies are available online.')
    .action((values: Record<string, unknown>) => {
      command = {
        action: 'item publish',
        ...writeFlags(values),
        variant: variantIdOf(values.variant),
        clearComingSoon: values.clearComingSoon === true,
      };
    });

  const price = program.command('price').description('Change existing item prices.');
  const setPrice = confirmationOptions(variantOptions(price.command('set').description('Set a fixed EUR price.')))
    .requiredOption('--price <EUR>', 'Positive EUR amount with up to two decimal places.')
    .action((values: Record<string, unknown>) => {
      command = {
        action: 'price set',
        ...writeFlags(values),
        variant: variantIdOf(values.variant),
        price: euroMinorOf(required(values.price, 'price').trim()),
      };
    });

  const preorder = program.command('preorder').description('Manage an existing pre-order.');
  const endPreorder = confirmationOptions(
    variantOptions(preorder.command('end').description('End a pre-order cycle.')),
  ).action((values: Record<string, unknown>) => {
    command = { action: 'preorder end', ...writeFlags(values), variant: variantIdOf(values.variant) };
  });

  const gallery = program.command('release').description('Edit a saved Release.').command('gallery');
  const addGallery = confirmationOptions(
    gallery.command('add').description('Append an image to a Release gallery.').addOption(environmentOption()),
  )
    .option('--id <id>', 'Release CMS ID.')
    .option('--slug <slug>', 'Release CMS slug.')
    .requiredOption('--image <file>', 'Path to the gallery image.')
    .requiredOption('--alt <text>', 'Image alternative text.')
    .option('--publish', 'Request Content Publication after saving the Release.')
    .action((values: Record<string, unknown>) => {
      const alt = required(values.alt, 'alt').trim();
      if (alt.length > 1000) throw new OpsError('--alt must be at most 1000 characters.');
      command = {
        action: 'release gallery add',
        ...writeFlags(values),
        release: releaseTarget(values),
        image: required(values.image, 'image'),
        alt,
        publish: values.publish === true,
      };
    });

  for (const leaf of [
    whoami,
    create,
    setup,
    set,
    createShow,
    find,
    showItem,
    publishItem,
    setPrice,
    endPreorder,
    addGallery,
  ]) {
    for (const option of leaf.options) {
      const flag = option.long;
      if (!flag) continue;
      let seen = false;
      leaf.on(`option:${option.name()}`, (value: unknown) => {
        if (seen) throw new OpsError(`Invalid or repeated option ${flag}.`);
        seen = true;
        // Commander can consume a following flag as a required value. Keep dash-prefixed values explicit.
        if (
          option.required &&
          typeof value === 'string' &&
          value.length > 1 &&
          value.startsWith('-') &&
          args.includes(flag)
        ) {
          throw new OpsError(`Supply ${flag} values beginning with a dash as ${flag}=value.`);
        }
      });
    }
  }

  program.parse(args.length ? args : ['--help'], { from: 'user' });
  if (!command) throw new OpsError('Unknown command. Run pnpm ops --help.');
  return command;
}
