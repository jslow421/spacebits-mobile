// The preset's environment, in the time zone that a test file names with `@time-zone`. The time zone can't be
// changed from inside a test, where `process.env` is only a copy.
const NativeEnvironment = require("jest-expo/src/preset/nativeEnvironment");

module.exports = class TimeZoneEnvironment extends NativeEnvironment {
	constructor(config, context) {
		const previous = process.env.TZ;
		process.env.TZ = context.docblockPragmas["time-zone"];
		super(config, context);
		this.previousTimeZone = previous;
	}

	async teardown() {
		await super.teardown();
		// The process is reused for other test files.
		if (this.previousTimeZone === undefined) delete process.env.TZ;
		else process.env.TZ = this.previousTimeZone;
	}
};
