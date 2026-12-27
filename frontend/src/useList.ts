import { useEffect, useState } from "react";
import { apiFetch } from "./auth";
import type { Page } from "./invoices";

type Result<T> = {
  url: string;
  reload: number;
  data?: Page<T>;
  failed?: boolean;
};

export function useList<T>(url: string, reload = 0) {
  const [result, setResult] = useState<Result<T>>();
  useEffect(() => {
    const controller = new AbortController();
    apiFetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data: Page<T> = await response.json();
        if (!controller.signal.aborted) setResult({ url, reload, data });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setResult({ url, reload, failed: true });
      });
    return () => controller.abort();
  }, [url, reload]);
  return result?.url === url && result.reload === reload ? result : undefined;
}
