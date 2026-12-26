/** Persisted route names are part of the player/social/native contract. */
export type Language = "ru" | "en";
export const routes = ["home","search","library","more"] as const;
export type PrimaryRoute = typeof routes[number];
export const secondaryRoutes = ["people","chats","rooms","top","quests","profile","settings"] as const;
export type Route = PrimaryRoute | typeof secondaryRoutes[number];
export function currentPrimary(route: string, settingsOpen: boolean): PrimaryRoute {
  if (settingsOpen || (secondaryRoutes as readonly string[]).includes(route)) return "more";
  if (routes.some(r => r === route)) return route as PrimaryRoute;
  return "home";
}
export const routeLabels = {
  home: ["graphic_eq","nav.home","Волна","Wave"], search: ["search","nav.search","Поиск","Search"],
  library: ["queue_music","nav.library","Медиа","Media"], more: ["more_horiz","nav.more","Ещё","More"],
} as const;
export const libraryTabs = [
  ["loc","folder","lib.loc","Мои файлы","My files"], ["pl","queue_music","lib.pl","Плейлисты","Playlists"],
  ["fav","favorite","lib.fav","Избранное","Favorites"], ["rec","history","lib.rec","Недавнее","Recent"],
  ["art","person","lib.art","Артисты","Artists"],
] as const;
export const settingsTabs = [
  ["acc","manage_accounts","set.acc","Аккаунты","Accounts"], ["prof","account_circle","set.tab.prof","Профиль","Profile"],
  ["sound","equalizer","set.tab.sound","Звук","Sound"], ["look","palette","set.tab.look","Вид","Appearance"],
  ["lib","library_music","set.tab.lib","Фонотека","Library"], ["priv","lock","set.tab.priv","Приватность","Privacy"],
  ["net","public","set.tab.net","Сеть","Network"], ["about","info","set.tab.about","О приложении","About"],
] as const;
