// Sort and the Distro & merch selects, shared by the list toolbar and the phone Filters sheet.
import { DISTRO_GROUP_VALUES } from '@blackbox/content-model';
import { NativeSelect } from '../ui/native-select';
import { formatLabel } from '../stock/FormatFilter';

export type ListCriteria = { q: string; area: string; format: string; sort: string };

export function SortSelect({ value, onChange }: { value: string; onChange(sort: string): void }) {
  return (
    <label className="lst-select">
      <span>Sort</span>
      <NativeSelect className="lst-control" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="title">Title A–Z</option>
        <option value="updated">Recently edited</option>
      </NativeSelect>
    </label>
  );
}

export function CatalogSelects({
  criteria,
  onCriteria,
}: {
  criteria: ListCriteria;
  onCriteria(patch: Partial<ListCriteria>): void;
}) {
  return (
    <>
      <NativeSelect
        className="lst-control"
        aria-label="Catalog area"
        value={criteria.area}
        onChange={(event) => onCriteria({ area: event.target.value })}
      >
        <option value="all">All areas</option>
        <option value="distro">Distro</option>
        <option value="merch">Merch</option>
      </NativeSelect>
      <NativeSelect
        className="lst-control"
        aria-label="Format"
        value={criteria.format}
        onChange={(event) => onCriteria({ format: event.target.value })}
      >
        <option value="">All formats</option>
        {DISTRO_GROUP_VALUES.map((format) => (
          <option key={format} value={format}>
            {formatLabel(format)}
          </option>
        ))}
      </NativeSelect>
    </>
  );
}
