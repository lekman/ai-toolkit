// Stories may load sample data.
export const Default = {
  loaders: [async () => ({ invoice: await fetch("/sample.json") })],
};
