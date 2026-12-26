/*
 * Focus / More, shared by desktop and mobile.
 *
 * Pure view: navigation and account state are supplied by the actual shell.
 * No signing in, network calls, hidden route switches or duplicate state.
 */
import type { ReactElement } from "react";

export type MoreRoute = "profile" | "chats" | "people" | "rooms" | "top" | "settings";
export type MoreLanguage = "ru" | "en";
export interface MorePageProps {
  navigate: (route: MoreRoute) => void;
  language: MoreLanguage;
  /** True only when the shell has confirmed a signed-in Meowave profile. */
  signedIn?: boolean;
  profileName?: string;
  /** Actual counts, if available; missing/invalid counts render no badge. */
  badges?: Partial<Record<"people" | "chats", number>>;
  /** The desktop rail has its own persistent settings action. */
  showSettings?: boolean;
}

type MoreItem = {
  route: Exclude<MoreRoute, "profile">;
  icon: string;
  title: string;
  description: string;
};
type Copy = {
  heading: string;
  subheading: string;
  profile: string;
  guest: string;
  guestDescription: string;
  profileDescription: string;
  social: string;
  application: string;
  guestNote: string;
  settings: MoreItem;
  socialItems: readonly MoreItem[];
};
const COPY: Record<MoreLanguage, Copy> = {
  ru: {
    heading: "Ещё",
    subheading: "Все разделы Meowave",
    profile: "Профиль",
    guest: "Гостевой режим",
    guestDescription: "Локальная библиотека работает без входа",
    profileDescription: "Аккаунт и музыкальный профиль",
    social: "Общение",
    application: "Приложение",
    guestNote: "Для общения нужен аккаунт Meowave. Музыка с устройства доступна без входа.",
    settings: {
      route: "settings", icon: "settings", title: "Настройки",
      description: "Внешний вид, звук, источники и рекомендации",
    },
    socialItems: [
      { route: "people", icon: "group", title: "Люди", description: "Друзья и поиск" },
      { route: "chats", icon: "chat", title: "Чаты", description: "Сообщения" },
      { route: "rooms", icon: "podcasts", title: "Комнаты", description: "Совместное прослушивание" },
      { route: "top", icon: "trophy", title: "Топ", description: "Рейтинг" },
    ],
  },
  en: {
    heading: "More",
    subheading: "All Meowave sections",
    profile: "Profile",
    guest: "Guest mode",
    guestDescription: "Your local library works without signing in",
    profileDescription: "Account and music profile",
    social: "Community",
    application: "App",
    guestNote: "Social features require a Meowave account. Music on your device works without signing in.",
    settings: {
      route: "settings", icon: "settings", title: "Settings",
      description: "Appearance, sound, sources and recommendations",
    },
    socialItems: [
      { route: "people", icon: "group", title: "People", description: "Friends and discovery" },
      { route: "chats", icon: "chat", title: "Chats", description: "Messages" },
      { route: "rooms", icon: "podcasts", title: "Rooms", description: "Listen together" },
      { route: "top", icon: "trophy", title: "Top", description: "Rankings" },
    ],
  },
};

function Icon({ name, className = "" }: { name: string; className?: string }): ReactElement {
  return (
    <span className={("material-symbols-rounded " + className).trim()} aria-hidden="true">
      {name}
    </span>
  );
}

function countFor(item: MoreItem, badges: MorePageProps["badges"]): number {
  const count = item.route === "people" || item.route === "chats" ? badges?.[item.route] : undefined;
  return typeof count === "number" && Number.isFinite(count) && count > 0
    ? Math.max(0, Math.floor(count))
    : 0;
}

function MoreRow({ item, badges, navigate }: {
  item: MoreItem;
  badges: MorePageProps["badges"];
  navigate: MorePageProps["navigate"];
}): ReactElement {
  const count = countFor(item, badges);
  const titleId = "focus-more-" + item.route + "-title";
  const detailId = "focus-more-" + item.route + "-description";
  const badgeId = "focus-more-" + item.route + "-badge";
  return (
    <button
      type="button"
      id={"focus-more-" + item.route}
      className="focus-more-row"
      data-focus-route={item.route}
      data-focus-nav={item.route}
      aria-labelledby={titleId}
      aria-describedby={count ? detailId + " " + badgeId : detailId}
      onClick={() => navigate(item.route)}
    >
      <Icon name={item.icon} className="focus-more-icon" />
      <span className="focus-more-copy">
        <strong id={titleId}>{item.title}</strong>
        <small id={detailId}>{item.description}</small>
      </span>
      {count > 0 ? (
        <span className="focus-more-badge" id={badgeId}>
          {count > 99 ? "99+" : String(count)}
        </span>
      ) : null}
      <Icon name="chevron_right" className="focus-more-chevron" />
    </button>
  );
}

export function MorePage({
  navigate,
  language,
  signedIn = false,
  profileName,
  badges,
  showSettings = true,
}: MorePageProps): ReactElement {
  const copy = COPY[language] || COPY.en;
  const name = signedIn && typeof profileName === "string" && profileName.trim()
    ? profileName.trim()
    : signedIn ? copy.profile : copy.guest;
  return (
    <div className="focus-more-page" lang={language} aria-labelledby="focus-more-heading">
      <header className="focus-more-heading">
        <h1 id="focus-more-heading">{copy.heading}</h1>
        <p>{copy.subheading}</p>
      </header>

      <button
        type="button"
        id="focus-more-profile"
        className="focus-more-profile"
        data-focus-route="profile"
        data-focus-nav="profile"
        aria-label={copy.profile}
        aria-describedby="focus-more-profile-description"
        onClick={() => navigate("profile")}
      >
        <Icon name="account_circle" className="focus-more-icon focus-more-avatar" />
        <span className="focus-more-copy">
          <strong>{name}</strong>
          <small id="focus-more-profile-description">
            {signedIn ? copy.profileDescription : copy.guestDescription}
          </small>
        </span>
        <Icon name="chevron_right" className="focus-more-chevron" />
      </button>

      <section className="focus-more-section" aria-labelledby="focus-more-social-heading">
        <h2 className="focus-more-section-title" id="focus-more-social-heading">{copy.social}</h2>
        <div className="focus-more-list">
          {copy.socialItems.map(item => (
            <MoreRow key={item.route} item={item} badges={badges} navigate={navigate} />
          ))}
        </div>
      </section>

      {showSettings&&<section className="focus-more-section" aria-labelledby="focus-more-app-heading">
        <h2 className="focus-more-section-title" id="focus-more-app-heading">{copy.application}</h2>
        <div className="focus-more-list">
          <MoreRow item={copy.settings} badges={badges} navigate={navigate} />
        </div>
      </section>}

      {!signedIn ? <p className="focus-more-note">{copy.guestNote}</p> : null}
    </div>
  );
}
export default MorePage;
