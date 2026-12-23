import { api } from "@/lib/api";
import type { AlertItem } from "@/lib/types";

export const ALERT_PAGE_SIZE = 20;

export type AlertList = {
  items: AlertItem[];
  total: number;
  page: number;
  page_size: number;
};

export function alertListQueryKey(locationId: number | null, page = 1) {
  return ["alerts", locationId, page, ALERT_PAGE_SIZE] as const;
}

export function fetchAlertList(locationId: number | null, page = 1) {
  if (!Number.isInteger(locationId)) {
    throw new Error("Cannot load alerts without a valid location.");
  }
  return api<AlertList>(
    `alerts?page=${page}&page_size=${ALERT_PAGE_SIZE}&location_id=${locationId}`,
  );
}
