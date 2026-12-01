import { BetterDiscord } from "@shared/*";
import SettingsStore from "../../global/stores/SettingsStore.ts";
import { GlobalModules } from "@global/*";

const CustomUserThemeState = BetterDiscord.Webpack.getMangled(
	BetterDiscord.Webpack.Filters.bySource(
		"setColors",
		"setChassisMixAmount",
		"setGradientAngle",
		"setAll",
		"colors:[],"
	),
	{
		state: (x) => x?.setState,
	}
);

const ThemeEnum = {
	DARK: "dark",
	LIGHT: "light",
	MIDNIGHT: "midnight",
	DARKER: "darker",
} as const;

let originalIsPreview: (() => boolean) | null = null;

export function applySavedClientTheme() {
	const customUserThemeSettings: any = SettingsStore.get("customUserThemeSettings");
	const gradientPresetId: number = SettingsStore.get("lastGradientSettingStore");

	if (customUserThemeSettings?.custom) {
		CustomUserThemeState.state.getState().setAll({
			colors: customUserThemeSettings.custom?.colors,
			chassisMixAmount: customUserThemeSettings.custom?.baseMix,
			gradientAngle: customUserThemeSettings.custom?.gradientAngle,
		});
	} else {
		CustomUserThemeState.state.setState(CustomUserThemeState.state.getInitialState());
	}

	const isSystem = customUserThemeSettings?.theme === "system";
	const theme =
		!isSystem && Object.values(ThemeEnum).includes(customUserThemeSettings?.theme)
			? customUserThemeSettings.theme
			: ThemeEnum.DARK;

	GlobalModules.Dispatcher.dispatch({
		type: "SELECTIVELY_SYNCED_USER_SETTINGS_UPDATE",
		changes: {
			appearance: {
				shouldSync: false,
				settings: {
					clientThemeSettings: customUserThemeSettings?.custom
						? customUserThemeSettings.custom
						: gradientPresetId > -1
							? { backgroundGradientPresetId: gradientPresetId }
							: null,
					theme,
					useSystemTheme: isSystem ? 2 : 1,
					developerMode: true,
				},
			},
		},
	});

	if (gradientPresetId >= 0) {
		GlobalModules.Dispatcher.dispatch({
			type: "UPDATE_BACKGROUND_GRADIENT_PRESET",
			presetId: gradientPresetId,
		});
	}
}

function persistSelection(args: any) {
	SettingsStore.set("customUserThemeSettings", {
		custom: args?.customUserThemeSettings ? args.customUserThemeSettings : false,
		theme: args?.theme ?? "dark",
	});
	SettingsStore.set(
		"lastGradientSettingStore",
		args?.backgroundGradientPresetId >= 0 ? args.backgroundGradientPresetId : -1
	);
}

function getBackgroundStore() {
	return BetterDiscord.Webpack.Stores.ClientThemesBackgroundStore;
}

function patchIsPreview() {
	const store = getBackgroundStore();
	if (originalIsPreview || !store) return;

	const proto = Object.getPrototypeOf(store);
	const desc = Object.getOwnPropertyDescriptor(proto, "isPreview");
	if (!desc?.get) return;

	originalIsPreview = desc.get;
	Object.defineProperty(proto, "isPreview", {
		configurable: true,
		enumerable: desc.enumerable,
		get() {
			if (SettingsStore.get("clientThemes")) return false;
			return originalIsPreview!.call(this);
		},
	});

	store.emitChange?.();
	BetterDiscord.Webpack.Stores.UserStore?.emitChange?.();
}

function restoreIsPreview() {
	const store = getBackgroundStore();
	if (!originalIsPreview || !store) return;
	Object.defineProperty(Object.getPrototypeOf(store), "isPreview", {
		configurable: true,
		enumerable: true,
		get: originalIsPreview,
	});
	originalIsPreview = null;
}

export default {
	name: "clientThemes",
	description: "Saves and applies gradient client themes.",
	waitFor: [
		BetterDiscord.Webpack.Filters.bySource(
			"backgroundGradientPresetId",
			"customUserThemeSettings",
			"SELECTIVELY_SYNCED_USER_SETTINGS_UPDATE"
		),
	],
	mangled: {
		saveClientTheme: (x: any) =>
			typeof x === "function" &&
			x.toString?.()?.includes?.("backgroundGradientPresetId") &&
			x.toString?.()?.includes?.("SELECTIVELY_SYNCED_USER_SETTINGS_UPDATE"),
	},
	apply(finale: any, patcher: any) {
		if (SettingsStore.get("clientThemes")) {
			patchIsPreview();
			applySavedClientTheme();
		}

		const mod = finale.modules?.[0];
		const saveKey =
			(finale.mangled?.saveClientTheme &&
				mod &&
				Object.keys(mod).find((k) => mod[k] === finale.mangled.saveClientTheme)) ||
			(mod &&
				Object.keys(mod).find((k) => {
					const src = mod[k]?.toString?.() ?? "";
					return (
						src.includes("backgroundGradientPresetId") &&
						src.includes("SELECTIVELY_SYNCED_USER_SETTINGS_UPDATE")
					);
				}));

		if (mod && saveKey) {
			patcher.instead(mod, saveKey, (_: any, [args]: any, originalFunction: Function) => {
				if (!SettingsStore.get("clientThemes")) return originalFunction.apply(_, [args]);

				persistSelection(args);
				applySavedClientTheme();
			});
		}

		// Safety nets: persist preset clicks and survive Exit Preview.
		patcher.before(GlobalModules.Dispatcher, "dispatch", (_: any, [action]: any) => {
			if (!action || !SettingsStore.get("clientThemes")) return;

			if (
				action.type === "UPDATE_BACKGROUND_GRADIENT_PRESET" &&
				action.presetId != null &&
				action.presetId >= 0
			) {
				SettingsStore.set("lastGradientSettingStore", action.presetId);
				SettingsStore.set("customUserThemeSettings", {
					custom: false,
					theme: SettingsStore.get("customUserThemeSettings")?.theme ?? "dark",
				});
			}

			if (action.type === "RESET_PREVIEW_CLIENT_THEME") {
				const presetId = SettingsStore.get("lastGradientSettingStore");
				if (presetId >= 0) queueMicrotask(() => applySavedClientTheme());
			}
		});
	},
	revert() {
		restoreIsPreview();
	},
};
