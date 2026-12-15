"use client";

import { type ReactNode, createContext, use } from "react";
import { navGroupsOf } from "@/lib/navigation";

const FlowMenuContext = createContext(false);

/** メニューの並べ方。業務画面の外枠で設定を渡し、パンくずリストが同じグループの名前を使う */
export const FlowMenuProvider = ({ usesFlowMenu, children }: { usesFlowMenu: boolean; children: ReactNode }) => (
  <FlowMenuContext value={usesFlowMenu}>{children}</FlowMenuContext>
);

export const useNavGroups = () => navGroupsOf(use(FlowMenuContext));
