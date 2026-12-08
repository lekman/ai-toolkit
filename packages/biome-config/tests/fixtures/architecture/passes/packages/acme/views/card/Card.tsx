export type CardProps = Readonly<{ title: string; lines: string[] }>;

// A view is a function, and props-readonly only reads the props type.
export function Card(props: CardProps) {
  return <h2>{props.title}</h2>;
}

// A type whose name does not end in Props is not checked.
export type CardState = { open: boolean };

export type ListProps<T> = Readonly<{ items: T[] }>;
