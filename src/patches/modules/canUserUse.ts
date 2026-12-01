import SettingsStore from "../../global/stores/SettingsStore.ts";
import { BetterDiscord } from "@shared/*";

const bypassMap: Record<string, string> = {
	emojisEverywhere: "emojiBypass",
	animatedEmojis: "emojiBypass",
	appIcons: "unlockAppIcons",
	clientThemes: "clientThemes",
	soundboardEverywhere: "soundmojiEnabled",
};

const canUserUse = BetterDiscord.Webpack.getMangled(
	BetterDiscord.Webpack.Filters.bySource(".getFeatureValue(", "isPremium"),
	{
		canUserUse: (x) =>
			typeof x === "function" && x.toString?.().includes?.(".getFeatureValue("),
	},
	{ mapDeclarations: true }
);

export default {
	name: "canUserUse",
	description: "Unlocks nitro-locked features based on settings.",
	waitFor: [
		BetterDiscord.Webpack.Filters.byKeys(
			"canUseClientThemes",
			"canUseCustomStickersEverywhere"
		),
	],
	apply(finale: any, patcher: any) {
		patcher.instead(canUserUse, "canUserUse", (_, [feature, user], originalFunction) => {
			const settingKey = bypassMap[feature?.name] ?? bypassMap[feature?.id];
			if (settingKey && SettingsStore.get(settingKey as any)) return true;
			return originalFunction(feature, user);
		});

		// Appearance / ClientThemesBackgroundStore gate on this wrapper.
		const premiumUtils = finale.modules?.[0];
		if (premiumUtils?.canUseClientThemes) {
			patcher.instead(premiumUtils, "canUseClientThemes", (_, args, original) => {
				if (SettingsStore.get("clientThemes")) return true;
				return original.apply(_, args);
			});
		}
		if (premiumUtils?.canUsePremiumAppIcons) {
			patcher.instead(premiumUtils, "canUsePremiumAppIcons", (_, args, original) => {
				if (SettingsStore.get("unlockAppIcons")) return true;
				return original.apply(_, args);
			});
		}

		if (SettingsStore.get("clientThemes")) {
			BetterDiscord.Webpack.Stores.UserStore?.emitChange?.();
		}
	},
};
