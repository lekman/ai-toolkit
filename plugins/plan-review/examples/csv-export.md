# CSV export of orders

> Goal: Account owners export any number of orders without the request timing out.

## Decisions

### D1: Where should the export run?

- (recommended) In a background job that writes the file to storage
- Inside the API request, streaming rows as they are read

### D2: How does the owner get the file?

- (recommended) A link in the app that stays valid for 24 hours
- An email with the file attached

## Views

### What changes: Exports run in a worker, outside the API request

The API only accepts the request. A new worker builds the file.

```d2
owner: Account owner {class: person}
backend: orders-api {
  api: Export endpoint {class: [service; changed]}
  jobs: Export queue {class: [queue; new]}
  worker: Export worker {class: [service; new]}
  db: Orders database {class: store}
  api -> jobs: queues export {class: new}
  jobs -> worker: delivers job {class: new}
  worker -> db: reads orders in pages {class: new}
}
files: File storage {class: [external; new]}
owner -> backend.api: asks for an export
backend.worker -> files: writes the CSV {class: new}
```

### How it flows: The owner gets a link once the file is ready

```d2
layout: sequence
owner: Account owner
api: Export endpoint
worker: Export worker
files: File storage
owner -> api: asks for an export
api -> owner: 202 Accepted, export id
api -> worker: queues the export
worker -> files: writes the CSV
worker -> api: marks the export ready
owner -> api: polls the export
api -> owner: a link valid for 24 hours
```

### What data: Each export is one row that tracks its state

```d2
exports: export {
  shape: sql-table
  id: uuid {constraint: primary-key}
  account_id: uuid
  state: "queued | running | ready | failed"
  file_key: text
  expires_at: timestamp
}
exports.class: new
```

## Steps

1. Add the export table
   - touches: exports
   - pr: A
2. Queue exports from the endpoint
   - depends: 1
   - touches: backend.api, backend.jobs
   - pr: B
3. Build the file in the worker
   - depends: 2
   - touches: backend.worker, files
   - pr: C

## Risks

- A very large account fills the worker's memory. The worker reads orders in pages of 5,000 and streams them to the file.
