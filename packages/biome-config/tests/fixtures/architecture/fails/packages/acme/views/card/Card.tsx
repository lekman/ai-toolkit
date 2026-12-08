type Base = Readonly<{ id: string }>;
export type CardProps = { title: string }; // expect: plugin/props-readonly
export interface BadgeProps { label: string } // expect: plugin/props-readonly
export interface PanelProps extends Base { open: boolean } // expect: plugin/props-readonly
export type ListProps<T> = { items: T[] }; // expect: plugin/props-readonly
// Readonly inside the shape does not make the props read-only.
export type TableProps = { rows: Readonly<string[]> }; // expect: plugin/props-readonly
