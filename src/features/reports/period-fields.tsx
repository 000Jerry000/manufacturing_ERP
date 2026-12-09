"use client";

import { useState } from "react";
import { FilterSelect } from "@/components/common/filter-select";
import { FilterField } from "@/components/common/list-controls";
import type { MonthRange, Period } from "@/features/reports/period";

type Option = { value: string; label: string };

type PeriodFieldsProps = { period: Period; range: MonthRange; periods: Option[]; months: Option[] };

/** 集計する期間の入力欄。「月を指定」を選んだときだけ、始まりと終わりの月を選べる */
export function PeriodFields({ period, range, periods, months }: PeriodFieldsProps) {
  const [selected, setSelected] = useState<string>(period);
  // 選べる月より前から始まる期間(前期など)では、最も古い月を初めの値にする
  const from = months.some((month) => month.value === range.from) ? range.from : months.at(-1)!.value;
  return (
    <>
      <FilterField id="period" label="集計する期間">
        <FilterSelect id="period" name="period" defaultValue={period} options={periods} onValueChange={setSelected} />
      </FilterField>
      {selected === "CUSTOM" && (
        <>
          <FilterField id="from" label="始まりの月">
            <FilterSelect id="from" name="from" defaultValue={from} options={months} />
          </FilterField>
          <FilterField id="to" label="終わりの月">
            <FilterSelect id="to" name="to" defaultValue={range.to} options={months} />
          </FilterField>
        </>
      )}
    </>
  );
}
