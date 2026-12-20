// Central switch between demo data and the real Express backend.
//
// VITE_USE_DEMO_DATA=false  -> every request goes to the backend at VITE_API_URL
// anything else (default)   -> requests are answered from src/data/demoData.ts

const env = import.meta.env;

export const API_URL: string =
  env["VITE_API_URL"] ?? "https://opspilot-1-nxos.onrender.com/api";
export const isDemoMode: boolean = env["VITE_USE_DEMO_DATA"] !== "false";

export const TOKEN_KEY = "opspilot_token";
