/** 選択欄に表示する最小限の情報。価格や連絡先などは含めない */
export type LookupOption = { id: string; code: string; name: string; description?: string };

export type ItemLookupOption = LookupOption & { unit: string };
