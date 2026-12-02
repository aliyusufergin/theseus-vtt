// For the UI check: no panel content, only a red square on the map.
export default async function (_el: HTMLElement, table: any) {
  const map = await table.use('map');
  return map.addLayer(20, (g: CanvasRenderingContext2D) => { g.fillStyle = 'red'; g.fillRect(50, 50, 100, 100); });
}
