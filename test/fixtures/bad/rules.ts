// A broken extension for the end-to-end test: its scenario passes, but `go` throws on the live table.
export default { commands: { ping() {}, go() { throw new Error('boom'); } } };
