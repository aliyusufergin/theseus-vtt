// For the UI check: rules are fine, the UI breaks when a note exists.
export default { commands: { note(ctx: any) { ctx.put('notes', 'n', { text: 'merhaba' }); } } };
