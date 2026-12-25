# Role-checked controller action

A controller delegates an order review request to a handler whose body runs in a wrapper callback.
The handler refuses callers outside the immutable `ACTION_ROLES.approve` list. Both the handler and
its route must name `app.approver` in `farsight roles`.

```sh
source_dir="$(pwd)/examples/role-actions"
cd "$(mktemp -d)"
farsight ingest "$source_dir" --repo role-actions --out graph.json
farsight roles --graph graph.json
```
