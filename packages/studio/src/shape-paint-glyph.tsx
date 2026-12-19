import type { ShapeDefinition } from '@koxora/editor-core';

export function ShapePaintGlyph({
  definition,
}: {
  definition: ShapeDefinition;
}) {
  const { paint } = definition;
  if (!paint) return null;

  const scale = 28 / Math.max(definition.width, definition.height);
  const width = definition.width * scale;
  const height = definition.height * scale;
  const colors = paint.appearance;
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" data-shape-paint="">
      <g
        transform={`translate(${(32 - width) / 2} ${(32 - height) / 2})`}
        strokeWidth={
          paint.layersOnly ? (colors.strokeWidth ?? 1) * scale : 0.85
        }
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {paint
          .layers(
            width,
            height,
            paint.layersOnly
              ? { ...colors, strokeWidth: (colors.strokeWidth ?? 1) * scale }
              : colors,
          )
          .map((layer, index) => (
            <path
              key={index}
              d={layer.d}
              fill={layer.fill}
              stroke={layer.stroke ?? 'none'}
              strokeWidth={layer.strokeWidth}
              fillRule={layer.fillRule}
              strokeLinecap={layer.linecap}
              strokeLinejoin={layer.linejoin}
              strokeDasharray={layer.dash}
            />
          ))}
        <path
          d={definition.path(width, height, 0)}
          fill="none"
          stroke={paint.layersOnly ? 'none' : colors.stroke}
        />
      </g>
    </svg>
  );
}
