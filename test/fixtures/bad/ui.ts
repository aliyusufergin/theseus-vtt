export default function (el: HTMLElement, table: { command(name: string): unknown }) {
  const b = document.createElement('button'); b.textContent = 'go'; b.onclick = () => table.command('go'); el.append(b);
}
