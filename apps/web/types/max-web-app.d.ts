// Ambient types for the MAX Bridge SDK loaded from https://st.max.ru/js/max-web-app.js.
// Only the surface the mini app uses; the full reference is in the
// max-messenger skill (references/mini-apps-bridge.md).

export {};

declare global {
  interface MaxWebAppInitDataUser {
    id: number;
    first_name?: string;
    last_name?: string;
    username?: string;
    language_code?: string;
    photo_url?: string;
  }

  interface MaxWebAppInitDataChat {
    id: number;
    type: "DIALOG" | "CHAT" | "CHANNEL";
  }

  interface MaxWebAppInitData {
    query_id?: string;
    ip?: string;
    auth_date?: number;
    hash?: string;
    user?: MaxWebAppInitDataUser;
    chat?: MaxWebAppInitDataChat;
    start_param?: string;
  }

  interface MaxWebAppBackButton {
    readonly isVisible: boolean;
    show(): void;
    hide(): void;
    onClick(callback: () => void): void;
    offClick(callback: () => void): void;
  }

  interface MaxWebAppRequestContactResult {
    phone: string;
    authDate: string;
    hash: string;
  }

  interface MaxWebApp {
    readonly initData: string;
    readonly initDataUnsafe: MaxWebAppInitData;
    readonly platform: "ios" | "android" | "desktop" | "web";
    readonly version: string;
    readonly BackButton: MaxWebAppBackButton;
    // Documented as auto-initialised; called defensively for older clients.
    ready?(): void;
    requestContact(): Promise<MaxWebAppRequestContactResult>;
    openLink(url: string): void;
    getViewportSize?(): Promise<{ height: string; width: string }>;
    enableClosingConfirmation?(): void;
  }

  interface Window {
    WebApp?: MaxWebApp;
  }
}
