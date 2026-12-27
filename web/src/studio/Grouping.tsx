/** 2+2+2+3, where a longer group is also a wider number. */
export function Grouping({ sizes }: { sizes: readonly number[] }) {
  const shortest = Math.min(...sizes)
  return (
    <>
      <span className="visually-hidden">{sizes.join('+')}</span>
      <span aria-hidden="true">
        {sizes.map((size, index) => (
          <span key={index}>
            {index > 0 && <span style={{ fontWeight: 400 }}>+</span>}
            <span style={{ fontStretch: size > shortest ? '125%' : '80%' }}>{size}</span>
          </span>
        ))}
      </span>
    </>
  )
}
