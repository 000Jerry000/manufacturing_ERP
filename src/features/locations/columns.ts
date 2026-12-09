import type { LocationItemRow } from "@/features/locations/queries";
import type { Column } from "@/lib/audit";

export const LOCATION_ITEM_COLUMNS: readonly Column<LocationItemRow>[] = [
  ["棚番", ({ location }) => location.code],
  ["説明", ({ location }) => location.name],
  ["状態", ({ location }) => (location.isActive ? "使用中" : "使用停止")],
  ["品目コード", ({ item }) => item?.code ?? ""],
  ["品名", ({ item }) => item?.name ?? ""],
  ["在庫数", ({ item, quantity }) => (item ? (quantity?.toString() ?? "0") : ""), "number"],
  ["単位", ({ item }) => item?.unit ?? ""],
];
