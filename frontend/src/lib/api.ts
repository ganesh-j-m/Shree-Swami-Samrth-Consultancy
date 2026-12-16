
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: unknown
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT = 20000;

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  form?: FormData,
  options: RequestOptions = {}
): Promise<T> {
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT;

  let timedOut = false;

  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const abortFromCaller = () => controller.abort();

  if (options.signal?.aborted) {
    controller.abort();
  } else {
    options.signal?.addEventListener("abort", abortFromCaller, {
      once: true,
    });
  }

  const headers: Record<string, string> = {
    "X-Requested-With": "XMLHttpRequest",
  };

  let payload: BodyInit | undefined;

  if (form) {
    payload = form;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  try {
    const res = await fetch("/api" + path, {
      method,
      headers,
      body: payload,
      credentials: "same-origin",
      signal: controller.signal,
    });

    const contentType = res.headers.get("content-type") ?? "";

    let data: any = null;

    if (contentType.includes("json")) {
      data = await res.json().catch(() => null);
    } else if (res.status !== 204) {
      const text = await res.text().catch(() => "");
      data = text || null;
    }

    if (!res.ok) {
      if (
        res.status === 401 &&
        !path.startsWith("/auth/login")
      ) {
        window.dispatchEvent(new Event("auth:expired"));
      }

      if (data?.code === "PASSWORD_CHANGE_REQUIRED") {
        window.dispatchEvent(
          new Event("auth:password-change")
        );
      }

      throw new ApiError(
        res.status,
        data?.error ??
        (typeof data === "string" && data
          ? data
          : `Request failed (${res.status})`),
        data?.code,
        data?.details
      );
    }

    return data as T;
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }

    if (timedOut) {
      throw new ApiError(
        408,
        "Request timed out. Please try again."
      );
    }

    if (controller.signal.aborted) {
      throw error;
    }

    throw new ApiError(
      0,
      "Network error. Please check your internet connection."
    );
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener(
      "abort",
      abortFromCaller
    );
  }
}

export const api = {
  get: <T = any>(p: string, options?: RequestOptions) =>
    request<T>("GET", p, undefined, undefined, options),

  post: <T = any>(
    p: string,
    b?: unknown,
    options?: RequestOptions
  ) => request<T>("POST", p, b ?? {}, undefined, options),

  put: <T = any>(
    p: string,
    b?: unknown,
    options?: RequestOptions
  ) => request<T>("PUT", p, b ?? {}, undefined, options),

  patch: <T = any>(
    p: string,
    b?: unknown,
    options?: RequestOptions
  ) => request<T>("PATCH", p, b ?? {}, undefined, options),

  del: <T = any>(p: string, options?: RequestOptions) =>
    request<T>("DELETE", p, undefined, undefined, options),

  upload: <T = any>(
    p: string,
    form: FormData,
    method = "POST",
    options?: RequestOptions
  ) => request<T>(method, p, undefined, form, options),
};

/** Build a query string, skipping empty values. */
export function qs(params: Record<string, unknown>): string {
  const searchParams = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (
      value !== undefined &&
      value !== null &&
      value !== ""
    ) {
      searchParams.set(key, String(value));
    }
  }

  const query = searchParams.toString();

  return query ? "?" + query : "";
}

/** Authenticated file download. */
export async function download(
  path: string,
  fallbackName: string
) {
  const res = await fetch("/api" + path, {
    credentials: "same-origin",
    headers: {
      "X-Requested-With": "XMLHttpRequest",
    },
  });

  if (!res.ok) {
    const data = await res.json().catch(() => null);

    throw new ApiError(
      res.status,
      data?.error ?? "Download failed"
    );
  }

  const contentDisposition =
    res.headers.get("content-disposition") ?? "";

  const match =
    /filename="?([^";]+)"?/.exec(contentDisposition);

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);

  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = match?.[1] ?? fallbackName;

  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Open a protected file in a new tab. */
export async function openFile(path: string) {
  const res = await fetch("/api" + path, {
    credentials: "same-origin",
    headers: {
      "X-Requested-With": "XMLHttpRequest",
    },
  });

  if (!res.ok) {
    throw new ApiError(
      res.status,
      "Could not open file"
    );
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);

  const newWindow = window.open(url, "_blank", "noopener");

  if (!newWindow) {
    URL.revokeObjectURL(url);
    throw new ApiError(
      0,
      "Browser blocked the new tab. Please allow pop-ups."
    );
  }

  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
