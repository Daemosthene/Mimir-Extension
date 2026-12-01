// Single source of truth for endpoints and IDs shared across the extension.
export const SERVER_ORIGIN = "https://mimir-server-daemosthene-mimir-extension.vercel.app";
export const API_URL = `${SERVER_ORIGIN}/api/mimir`;
export const IMAGE_URL = `${SERVER_ORIGIN}/api/capture-image`;
export const VERIFY_URL = `${SERVER_ORIGIN}/api/verify-subscription`;
/** Mimir's website (the mimir-landing project). The API server keeps a copy at /privacy for older versions. */
export const SITE_ORIGIN = "https://mimir-extension.vercel.app";
export const PRIVACY_URL = `${SITE_ORIGIN}/privacy`;

/** The extension's ID on extensionpay.com (must match EXTPAY_ID on the server). */
export const EXTPAY_ID = "mimir";
