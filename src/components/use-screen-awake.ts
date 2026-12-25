import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { useEffect } from "react";

let uses = 0;

const warn = (error: unknown) => {
	if (__DEV__) console.warn(error);
};

/** Stops the screen from sleeping while `isOn`. Failing to is no reason to stop anything else. */
export function useScreenAwake(isOn: boolean) {
	useEffect(() => {
		if (!isOn) return;
		// A tag of its own, so that a release still on its way can't undo a later request.
		const tag = `screen-awake-${++uses}`;
		const activated = activateKeepAwakeAsync(tag);
		activated.catch(warn);
		return () => {
			void activated.then(() => deactivateKeepAwake(tag)).catch(warn);
		};
	}, [isOn]);
}
