Generate the OpenAPI schema from the running backend and check it in here so
the frontend's `openapi-typescript` codegen and the eval harness's
`Citation`/`QueryResponse` shapes have one committed source of truth
(implementation plan §4):

```bash
cd backend
python -c "import json; from ragapp.main import app; print(json.dumps(app.openapi()))" > ../docs/openapi/openapi.json
```

Then, in `frontend/`:

```bash
npx openapi-typescript ../docs/openapi/openapi.json -o src/types/api.generated.ts
```

Not wired up yet — `frontend/src/types/api.ts` is still a hand-written
mirror (see implementation plan §3d step 5). Switch once the schema is
stable enough that hand-maintaining both sides becomes a liability.
