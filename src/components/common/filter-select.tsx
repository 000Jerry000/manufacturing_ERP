"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type FilterSelectProps = {
  id: string;
  name: string;
  defaultValue: string;
  options: { value: string; label: string }[];
  /** 選んだ内容によって、ほかの欄を出し分けるときに使う */
  onValueChange?: (value: string) => void;
};

/** 検索条件用の選択欄。値はフォーム送信で URL に反映される */
export function FilterSelect({ id, name, defaultValue, options, onValueChange }: FilterSelectProps) {
  return (
    <Select name={name} defaultValue={defaultValue} onValueChange={onValueChange}>
      <SelectTrigger id={id} className="min-w-36">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
