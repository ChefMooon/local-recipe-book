declare module "qrcode" {
  export type QRCodeErrorCorrectionLevel =
    | "L"
    | "M"
    | "Q"
    | "H"
    | "low"
    | "medium"
    | "quartile"
    | "high";

  export interface QRCodeToStringOptions {
    type?: "svg" | "utf8" | "terminal";
    errorCorrectionLevel?: QRCodeErrorCorrectionLevel;
    margin?: number;
    scale?: number;
    width?: number;
    color?: {
      dark?: string;
      light?: string;
    };
  }

  export function toString(
    text: string,
    options?: QRCodeToStringOptions
  ): Promise<string>;
}

declare module "dom-accessibility-api" {
  export interface ComputeTextAlternativeOptions {
    compute?: "description" | "name";
    computedStyleSupportsPseudoElements?: boolean;
    getComputedStyle?: typeof window.getComputedStyle;
    hidden?: boolean;
  }

  export function computeAccessibleName(
    root: Element,
    options?: ComputeTextAlternativeOptions
  ): string;

  export function computeAccessibleDescription(
    root: Element,
    options?: ComputeTextAlternativeOptions
  ): string;
}
