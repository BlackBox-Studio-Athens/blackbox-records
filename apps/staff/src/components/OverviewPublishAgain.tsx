import { createRoot } from 'react-dom/client';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';

/**
 * Asks to confirm Publish again for a stopped shop update; resolves true on Publish again.
 * shortcut: it mounts its own React root so the Overview bundle carries no dialog code; move it into the Overview
 * tree behind lazy() if the Overview budget gains room.
 */
export function confirmPublishAgain(title: string): Promise<boolean> {
  // There is no dialog trigger, so focus goes back to the row's button by hand.
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  return new Promise((resolve) => {
    let confirmed = false;
    const close = () => {
      resolve(confirmed);
      // Unmount after this event, once the dialog has closed and returned focus.
      window.setTimeout(() => {
        root.unmount();
        host.remove();
      });
    };
    root.render(
      <AlertDialog defaultOpen onOpenChange={(open) => !open && close()}>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Publish {title} to the shop again?</AlertDialogTitle>
            <AlertDialogDescription>This replaces the stopped update.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => (confirmed = true)}>Publish again</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );
  });
}
