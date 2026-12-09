import {
  Boxes,
  Calculator,
  ChartColumn,
  ClipboardList,
  Factory,
  LayoutDashboard,
  type LucideIcon,
  ReceiptJapaneseYen,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Truck,
  UsersRound,
} from "lucide-react";
import type { NavGroupKey } from "@/lib/navigation";

export const GROUP_ICONS: Record<NavGroupKey, LucideIcon> = {
  dashboard: LayoutDashboard,
  sales: ClipboardList,
  production: Factory,
  purchasing: ShoppingCart,
  stock: Boxes,
  costing: Calculator,
  quality: ShieldCheck,
  shipping: Truck,
  finance: ReceiptJapaneseYen,
  hr: UsersRound,
  analysis: ChartColumn,
  system: Settings,
};
