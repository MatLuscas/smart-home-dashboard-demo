/** Raeumt den Inhalt eines Dialogs erst weg, wenn er ausgeblendet ist (_dialog.scss), sonst faellt er vorher leer zusammen */
export function afterClose(dialog: HTMLDialogElement | undefined, clear: () => void) {
  setTimeout(() => { if (!dialog?.open) clear(); }, 180);
}
