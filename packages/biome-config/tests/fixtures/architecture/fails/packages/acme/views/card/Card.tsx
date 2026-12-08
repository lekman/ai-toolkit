export type CardProps = { title: string }; // expect: plugin/props-readonly
export interface BadgeProps { label: string } // expect: plugin/props-readonly
// Readonly inside the shape does not make the props read-only.
export type ListProps = { items: Readonly<string[]> }; // expect: plugin/props-readonly
