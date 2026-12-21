# {What the plan delivers}

> Goal: {One sentence: what is true for the user when this is done.}

## Decisions

### D1: {A question the reviewer answers}

- (recommended) {The option you would pick}
- {Another option}

## Views

### What changes: {A claim of four or more words about the change}

{One or two sentences on what the diagram shows.}

```d2
app: Application {
  api: API {class: [service; changed]}
  store: New store {class: [store; new]}
  api -> store: writes records {class: new}
}
```

## Steps

1. {First step}
   - touches: app.store
   - pr: A
2. {Second step}
   - depends: 1
   - touches: app.api
   - pr: B

## Risks

- {What could go wrong, and what you would do}
