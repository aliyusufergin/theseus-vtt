export default function (el: HTMLElement, table: any) {
  el.textContent = 'notlar';
  table.onState((s: any) => { if (s.notes?.n) (undefined as any).text; });
}
