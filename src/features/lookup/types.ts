import type { TaxRounding } from "@/generated/prisma/enums";

/** 選択欄に表示する最小限の情報。価格や連絡先などは含めない */
export type LookupOption = { id: string; code: string; name: string; description?: string };

export type ItemLookupOption = LookupOption & { unit: string };

/** 伝票の明細で品目を選んだときに、行へ書き込む初期値 */
export type LineItemOption = ItemLookupOption & { specification: string; unitPrice: string };

export type SalesCustomerOption = LookupOption & {
  taxRounding: TaxRounding;
  paymentTerms: string;
  address: string;
  salesRep: LookupOption | null;
};
