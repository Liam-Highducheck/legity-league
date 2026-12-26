import type { ConfigContext, ExpoConfig } from 'expo/config'

// app.json holds the real (store) app. Setting APP_VARIANT=development turns it into a separate "Legity League Dev" app with
// its own bundle ID, so a development build and the TestFlight/App Store build can be installed side by side. iOS allows
// only one app per bundle ID, so without this a TestFlight install replaces the dev build and vice versa.
//
// Release is the default, and eas.json sets APP_VARIANT explicitly for every profile, so a stray shell variable can't change
// which app a store build is signed for. Local development goes through the `dev` and `ios:dev` scripts in package.json.
//
// Scene support is what lets a build made with Xcode 27 (iOS 27 SDK) launch at all. It is on for the dev app only: with it, iOS can
// wake the closed app in the background without starting JavaScript (expo/expo#52878), which would break background sleep sync.
// Store builds don't need it while EAS builds SDK 57 with Xcode 26. Expo SDK 58 always uses scenes, so remove this when upgrading.
type Plugins = NonNullable<ExpoConfig['plugins']>
const withSceneSupport = (plugins: Plugins = []): Plugins =>
  plugins.map((plugin) => {
    if (!Array.isArray(plugin) || plugin[0] !== 'expo-build-properties') return plugin
    const props = plugin[1] as { ios?: object } | undefined
    return ['expo-build-properties', { ...props, ios: { ...props?.ios, enableSceneSupport: true } }]
  })

export default ({ config }: ConfigContext): ExpoConfig => {
  if (process.env.APP_VARIANT !== 'development') return config as ExpoConfig

  const bundle = `${config.ios?.bundleIdentifier ?? 'com.legityleague.app'}.dev`
  return {
    ...config,
    name: 'Legity League Dev',
    scheme: 'legityleague-dev',
    // a purple icon with a DEV band, so the dev app is obvious next to the real one (regenerate with scripts/make-icons.py)
    icon: './assets/icon-dev.png',
    plugins: withSceneSupport(config.plugins),
    ios: { ...config.ios, bundleIdentifier: bundle },
    android: {
      ...config.android,
      package: bundle,
      adaptiveIcon: { ...config.android?.adaptiveIcon, backgroundImage: './assets/android-icon-background-dev.png' },
    },
  } as ExpoConfig
}
