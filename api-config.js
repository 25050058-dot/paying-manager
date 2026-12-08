const isLocalHost = ["localhost", "127.0.0.1"].includes(location.hostname);
window.FINANCE_API_URL =
  window.FINANCE_API_URL ||
  (isLocalHost ? `http://${location.hostname}:8000` : "");
