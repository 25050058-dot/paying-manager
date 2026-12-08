import { FinanceStore } from "./finance-store.js";

const SESSION_KEY = "finance-account-session";
const DEMO_ACCOUNTS_KEY = "finance-demo-accounts";
const DEMO_PASSWORD_ITERATIONS = 310_000;
const API_BASE_URL = String(window.FINANCE_API_URL || "").replace(/\/+$/, "");
let activeDemoSession = null;

function createId(prefix) {
  const suffix = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${suffix}`;
}

export class FinanceApi {
  constructor(token = "") {
    this.token = token;
  }

  async request(path, { method = "GET", body } = {}) {
    if (!API_BASE_URL) {
      const error = new Error("Chưa cấu hình địa chỉ backend API cho ứng dụng.");
      error.code = "api_not_configured";
      throw error;
    }

    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.token) headers.Authorization = `Bearer ${this.token}`;

    let response;
    try {
      response = await fetch(`${API_BASE_URL}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (cause) {
      const error = new Error(
        "Không thể kết nối backend; thay đổi vẫn được lưu trên thiết bị.",
        { cause },
      );
      error.code = "network_error";
      throw error;
    }

    const responseText = await response.text();
    let payload = null;
    if (responseText) {
      try {
        payload = JSON.parse(responseText);
      } catch {
        throw new Error("Backend trả về dữ liệu không hợp lệ.");
      }
    }
    if (!response.ok) {
      const error = new Error(
        payload?.error?.message || `Yêu cầu thất bại (${response.status}).`,
      );
      error.status = response.status;
      error.code = payload?.error?.code || "request_failed";
      throw error;
    }
    return payload;
  }
}

export class AccountSession {
  static read() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      const session = raw ? JSON.parse(raw) : null;
      if (
        !session ||
        typeof session.token !== "string" ||
        !session.user ||
        typeof session.user.id !== "string" ||
        typeof session.user.username !== "string"
      ) {
        return null;
      }
      return session;
    } catch (error) {
      throw new Error(`Không thể đọc phiên đăng nhập: ${error.message}`);
    }
  }

  static save(session) {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (error) {
      throw new Error(`Không thể lưu phiên đăng nhập: ${error.message}`);
    }
  }

  static clear() {
    localStorage.removeItem(SESSION_KEY);
  }

  static async login(username, password) {
    return new FinanceApi().request("/api/auth/login", {
      method: "POST",
      body: { username, password },
    });
  }

  static async register(username, password) {
    return new FinanceApi().request("/api/auth/register", {
      method: "POST",
      body: { username, password },
    });
  }

  static async logout(token) {
    return new FinanceApi(token).request("/api/auth/logout", {
      method: "POST",
      body: {},
    });
  }
}

function bytesToHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(value) {
  if (typeof value !== "string" || !/^(?:[0-9a-f]{2})+$/i.test(value)) {
    throw new Error("Thông tin mật khẩu demo trên trình duyệt không hợp lệ.");
  }
  return Uint8Array.from(value.match(/.{2}/g), (byte) => parseInt(byte, 16));
}

async function deriveDemoPasswordHash(password, salt) {
  if (!globalThis.crypto?.subtle || !globalThis.crypto?.getRandomValues) {
    throw new Error("Trình duyệt không hỗ trợ xác minh mật khẩu demo an toàn.");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const hash = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: DEMO_PASSWORD_ITERATIONS,
      hash: "SHA-256",
    },
    key,
    256,
  );
  return new Uint8Array(hash);
}

function readDemoAccounts() {
  const raw = localStorage.getItem(DEMO_ACCOUNTS_KEY);
  if (!raw) return [];
  let accounts;
  try {
    accounts = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Không thể đọc tài khoản demo trên trình duyệt: ${error.message}`);
  }
  if (!Array.isArray(accounts)) {
    throw new Error("Danh sách tài khoản demo trên trình duyệt không hợp lệ.");
  }
  return accounts;
}

export class DemoAccountSession {
  static read() {
    return activeDemoSession;
  }

  static readLegacySession() {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    let session;
    try {
      session = JSON.parse(raw);
    } catch (error) {
      throw new Error(`Không thể đọc phiên đăng nhập cũ: ${error.message}`);
    }
    if (
      session?.demo === true ||
      typeof session?.token !== "string" ||
      typeof session?.user?.id !== "string" ||
      typeof session?.user?.username !== "string"
    ) {
      return null;
    }
    return session;
  }

  static save(session) {
    if (session?.demo !== true || !session.user?.id || !session.user?.username) {
      throw new Error("Phiên tài khoản demo không hợp lệ.");
    }
    activeDemoSession = session;
    localStorage.removeItem(SESSION_KEY);
  }

  static clear() {
    activeDemoSession = null;
    localStorage.removeItem(SESSION_KEY);
  }

  static async register(username, password) {
    if (!/^[A-Za-z0-9_]{3,32}$/.test(username)) {
      throw new Error("Tên đăng nhập phải có 3–32 ký tự chữ, số hoặc dấu gạch dưới.");
    }
    if (typeof password !== "string" || password.length < 12 || password.length > 128) {
      throw new Error("Mật khẩu phải có từ 12 đến 128 ký tự.");
    }
    const normalizedUsername = username.toLowerCase();
    const accounts = readDemoAccounts();
    if (accounts.some((account) => account.normalizedUsername === normalizedUsername)) {
      throw new Error("Tên đăng nhập này đã được đăng ký trên trình duyệt.");
    }

    if (!globalThis.crypto?.getRandomValues) {
      throw new Error("Trình duyệt không hỗ trợ tạo tài khoản demo an toàn.");
    }
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const verifier = await deriveDemoPasswordHash(password, salt);
    const previousSession = this.readLegacySession();
    const id =
      previousSession?.user.username.toLowerCase() === normalizedUsername
        ? previousSession.user.id
        : createId("demo");
    accounts.push({
      id,
      username,
      normalizedUsername,
      salt: bytesToHex(salt),
      verifier: bytesToHex(verifier),
      iterations: DEMO_PASSWORD_ITERATIONS,
    });
    try {
      localStorage.setItem(DEMO_ACCOUNTS_KEY, JSON.stringify(accounts));
    } catch (error) {
      throw new Error(`Không thể lưu tài khoản demo trên trình duyệt: ${error.message}`);
    }
    return { demo: true, user: { id, username } };
  }

  static async login(username, password) {
    const normalizedUsername = username.toLowerCase();
    const account = readDemoAccounts().find(
      (item) => item.normalizedUsername === normalizedUsername,
    );
    if (
      !account ||
      typeof password !== "string" ||
      account.iterations !== DEMO_PASSWORD_ITERATIONS
    ) {
      throw new Error("Tên đăng nhập hoặc mật khẩu không đúng trên trình duyệt này.");
    }
    const salt = hexToBytes(account.salt);
    const expected = hexToBytes(account.verifier);
    const actual = await deriveDemoPasswordHash(password, salt);
    let difference = expected.length ^ actual.length;
    for (let index = 0; index < Math.min(expected.length, actual.length); index += 1) {
      difference |= expected[index] ^ actual[index];
    }
    if (difference !== 0) {
      throw new Error("Tên đăng nhập hoặc mật khẩu không đúng trên trình duyệt này.");
    }
    return {
      demo: true,
      user: { id: account.id, username: account.username },
    };
  }

  static logout() {
    this.clear();
  }
}

export class AccountFinanceStore {
  constructor(session, onStatus = () => {}) {
    this.session = session;
    this.localStore = new FinanceStore(session.user.id);
    this.api = new FinanceApi(session.token);
    this.onStatus = onStatus;
    this.syncPromise = null;
    this.discardPromise = null;
  }

  async initialize() {
    await this.localStore.initialize();
    try {
      await this.synchronize();
    } catch (error) {
      if (error.status === 401) throw error;
      await this.reportPending(error);
    }
    return this.localStore.getState();
  }

  getState() {
    return this.localStore.getState();
  }

  getLegacyState() {
    return this.localStore.getLegacyState();
  }

  getPendingOperations() {
    return this.localStore.getPendingOperations();
  }

  async createFund(payload) {
    const operationPayload = {
      ...payload,
      id: payload.id || createId("fund"),
    };
    return this._queueOperation("createFund", operationPayload);
  }

  updateFund(fundId, payload) {
    return this._queueOperation("updateFund", { fundId, payload });
  }

  deleteFund(fundId) {
    return this._queueOperation("deleteFund", { fundId });
  }

  async createTransaction(payload) {
    return this._queueOperation("createTransaction", {
      ...payload,
      id: payload.id || createId("transaction"),
      occurredAt: payload.occurredAt || new Date().toISOString(),
    });
  }

  deleteTransaction(transactionId) {
    return this._queueOperation("deleteTransaction", { transactionId });
  }

  async closePeriod() {
    const state = await this.localStore.getState();
    return this._queueOperation("closePeriod", { periodId: state.periodId });
  }

  replaceState(payload) {
    return this._queueOperation("replaceState", { state: payload });
  }

  setNotes(notes, baseNotes) {
    return this._queueOperation("setNotes", { baseNotes, notes });
  }

  async synchronize() {
    if (this.discardPromise) return this.discardPromise;
    if (this.syncPromise) return this.syncPromise;
    this.syncPromise = this._synchronize();
    try {
      return await this.syncPromise;
    } finally {
      this.syncPromise = null;
    }
  }

  async discardPendingAndRefresh() {
    if (this.syncPromise) {
      throw new Error("Đang đồng bộ dữ liệu. Hãy thử bỏ chờ lại sau.");
    }
    if (this.discardPromise) return this.discardPromise;
    this.discardPromise = this._discardPendingAndRefresh();
    try {
      return await this.discardPromise;
    } finally {
      this.discardPromise = null;
    }
  }

  async _discardPendingAndRefresh() {
    const pendingBefore = await this.localStore.getPendingOperations();
    const remoteState = await this.api.request("/api/state");
    const pendingAfter = await this.localStore.getPendingOperations();
    if (
      pendingBefore.length !== pendingAfter.length ||
      pendingBefore.some(
        (operation, index) => operation.id !== pendingAfter[index]?.id,
      )
    ) {
      throw new Error("Hàng đợi thay đổi trong lúc đồng bộ. Hãy thử lại.");
    }
    await this.localStore.setPendingOperations([]);
    await this.localStore.replaceState(remoteState);
    this.onStatus({ state: "synced", username: this.session.user.username });
    return remoteState;
  }

  async _queueOperation(type, payload) {
    const operation = { id: createId("sync"), type, payload };
    const operations = await this.localStore.getPendingOperations();
    operations.push(operation);
    await this.localStore.setPendingOperations(operations);

    try {
      await this._applyOperation(operation);
    } catch (error) {
      await this._removeOperation(operation.id);
      throw error;
    }

    if (navigator.onLine) {
      try {
        await this.synchronize();
      } catch (error) {
        await this.reportPending(error);
      }
    } else {
      await this.reportPending();
    }
    return this.localStore.getState();
  }

  async _synchronize() {
    let revisionConflicts = 0;
    const pendingAtStart = await this.localStore.getPendingOperations();
    const pendingIdsAtStart = new Set(pendingAtStart.map((operation) => operation.id));
    const localBeforeSync = await this.localStore.getState();
    this.onStatus({ state: "syncing" });

    try {
      while (true) {
        const operations = await this.localStore.getPendingOperations();
        const remoteState = await this.api.request("/api/state");
        await this.localStore.replaceState(remoteState);

        if (operations.length === 0) {
          this.onStatus({ state: "synced", username: this.session.user.username });
          return remoteState;
        }

        let revisionConflict = false;
        let revision = remoteState.revision;
        for (const operation of operations) {
          let optimisticState;
          try {
            optimisticState = await this._applyOperation(operation);
          } catch (error) {
            error.code = error.code || "sync_operation_conflict";
            throw error;
          }

          try {
            const syncedState = await this.api.request("/api/sync", {
              method: "POST",
              body: {
                operationId: operation.id,
                baseRevision: revision,
                state: optimisticState,
              },
            });
            await this.localStore.replaceState(syncedState);
            revision = syncedState.revision;
            await this._removeOperation(operation.id);
          } catch (error) {
            if (error.status === 409 && error.code === "revision_conflict") {
              revisionConflict = true;
              revisionConflicts += 1;
              break;
            }
            throw error;
          }
        }

        if (revisionConflict) {
          if (revisionConflicts > 5) {
            throw new Error("Dữ liệu đang thay đổi liên tục trên thiết bị khác. Hãy thử đồng bộ lại.");
          }
          continue;
        }

        if ((await this.localStore.getPendingOperations()).length === 0) {
          continue;
        }
      }
    } catch (error) {
      await this.localStore.replaceState(localBeforeSync);
      const currentOperations = await this.localStore.getPendingOperations();
      for (const operation of currentOperations) {
        if (!pendingIdsAtStart.has(operation.id)) {
          await this._applyOperation(operation);
        }
      }
      throw error;
    }
  }

  async _applyOperation(operation) {
    const { type, payload } = operation;
    switch (type) {
      case "createFund":
        return this.localStore.createFund(payload);
      case "updateFund":
        return this.localStore.updateFund(payload.fundId, payload.payload);
      case "deleteFund": {
        const state = await this.localStore.getState();
        if (!state.funds.some((fund) => fund.id === payload.fundId)) return state;
        return this.localStore.deleteFund(payload.fundId);
      }
      case "createTransaction":
        return this.localStore.createTransaction(payload);
      case "deleteTransaction": {
        const state = await this.localStore.getState();
        if (!state.transactions.some((item) => item.id === payload.transactionId)) return state;
        return this.localStore.deleteTransaction(payload.transactionId);
      }
      case "closePeriod": {
        const state = await this.localStore.getState();
        if (state.periodId !== payload.periodId) return state;
        return this.localStore.closePeriod();
      }
      case "replaceState":
        return this.localStore.replaceState(payload.state);
      case "setNotes":
        return this.localStore.mergeNotes(payload.baseNotes, payload.notes);
      default:
        throw new Error("Có thao tác chờ đồng bộ không được hỗ trợ.");
    }
  }

  async _removeOperation(operationId) {
    const operations = await this.localStore.getPendingOperations();
    await this.localStore.setPendingOperations(
      operations.filter((operation) => operation.id !== operationId),
    );
  }

  async reportPending(error) {
    const operations = await this.localStore.getPendingOperations();
    this.onStatus({
      state: "pending",
      count: operations.length,
      message: error?.message || "",
    });
  }
}
