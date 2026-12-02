export default [
  { name: 'not yokken → bir şey olmuyor', async run() {} },
  { name: 'GM not yazınca → not kaydediliyor', async run(t: any) { await t.ok(t.gm, 'ui-throws', 'note'); } },
];
