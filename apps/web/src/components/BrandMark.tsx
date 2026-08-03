// Product name comes from the design-system brand token so white-label is one change.
const BRAND = 'RedCell';

export function BrandMark({ small = false }: { small?: boolean }) {
  return (
    <span className="brandmark" style={small ? { fontSize: 13 } : undefined}>
      <span className="mk" style={small ? { width: 22, height: 22, fontSize: 12 } : undefined}>
        ◆
      </span>
      {BRAND}
    </span>
  );
}
