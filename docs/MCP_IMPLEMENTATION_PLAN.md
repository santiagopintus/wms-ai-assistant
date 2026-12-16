# Plan de implementación: WMS Copilot con servidor MCP propio y UI generativa

> **Documento temporal.** Es la hoja de ruta de la migración. El **último paso (Fase 8)** es eliminarlo o
> reemplazarlo por la documentación permanente de cómo funciona el MCP. Marcar cada casilla al terminar.

## Rama de trabajo

**Todo el plan se implementa en la rama `claude/mcp-server`.** Cada fase se commitea y se sube ahí; `main` no
recibe nada de esta migración hasta que **todas** las fases (1–8) estén completas, CI esté en verde en
`claude/mcp-server` y el checklist de la sección 10 esté cumplido. Recién entonces se abre **un único PR**
`claude/mcp-server` → `main`. Si se trabaja desde otra rama (p. ej. una sesión con su propia rama), esa rama debe
partir de `claude/mcp-server` y volver a ella por fast-forward, nunca a `main`.

## 0. Objetivo y criterios de éxito

Convertir el copiloto de bodega en un producto full-stack de IA con:

1. Un **servidor MCP propio** (TypeScript, SDK oficial) que expone herramientas reales sobre PostgreSQL.
2. Un **backend cliente MCP** que orquesta el modelo (Groq vía AI SDK) usando esas herramientas.
3. Una **UI Next.js con interfaces generativas**: cada llamada a herramienta se renderiza como un componente
   (tarjeta, tabla, gráfico D3) en tiempo real, no solo como texto.
4. Despliegue en producción con autenticación, observabilidad y pruebas automatizadas.

**Listo para producción significa:** todas las fases completas en `claude/mcp-server`, el checklist de la sección 10 en verde, CI
verde, y el mismo servidor MCP utilizable desde Claude Desktop.

## 1. Arquitectura objetivo

```
apps/web (Next.js, sin secretos)
  └─ useChat ──► apps/backend  /api/chat   (Express: cliente MCP + Groq, secretos del LLM)
        UI generativa:                        │  Streamable HTTP + Bearer
        tool part → componente                ▼
                                       apps/mcp-server  (SDK oficial MCP)
                                         tools · resources · prompts
                                         └─► Postgres (rol de solo lectura)
                                       stdio ─► Claude Desktop / MCP Inspector

packages/wms-contracts  → schemas zod compartidos (servidor valida salida, web valida antes de pintar)
```

Fronteras de confianza: el navegador nunca habla con Postgres, Groq ni el MCP; el modelo solo puede ejecutar
herramientas tipadas y de solo lectura; el MCP solo tiene un rol de BD sin permisos de escritura.

## 2. Estado actual

| Fase | Descripción                                          | Estado                                                     |
| ---- | ---------------------------------------------------- | ---------------------------------------------------------- |
| 1    | Servidor MCP (`apps/mcp-server`)                     | ✅                                                         |
| 2    | Contratos compartidos                                | ✅                                                         |
| 3    | Backend como cliente MCP                             | ✅                                                         |
| 4    | UI generativa                                        | ✅ (stretch de escritura pendiente)                        |
| 5    | Calidad y pruebas                                    | ✅ (evals: falta la primera corrida con Groq)              |
| 6    | Seguridad y observabilidad                           | ✅ (alertas de uptime: se configuran al desplegar, Fase 7) |
| 7    | Despliegue a producción                              | ⬜                                                         |
| 8    | Cierre: documentación del MCP y borrado de este plan | ⬜                                                         |

## Fase 1 — Servidor MCP ✅

- [x] Workspace `apps/mcp-server` con `@modelcontextprotocol/sdk` y `zod`.
- [x] Tools de solo lectura con `outputSchema` + `structuredContent`: `get_stock`, `get_all_stock`,
      `get_top_selling_products`, `get_low_stock_items`, `get_stock_history` (nivel estimado: no hay ledger).
- [x] Resources `wms://catalog`, `wms://product/{sku}`; prompt `weekly_restock_review`.
- [x] Transportes stdio y Streamable HTTP (stateless, Bearer, validación de `Origin`).
- [x] Rol de BD de solo lectura (`supabase/readonly-role.sql`), `statement_timeout`, `LIMIT`.
- [x] 8 pruebas con `InMemoryTransport`.
- [ ] **Pendiente de Fase 1 (ejecutar antes de seguir):** aplicar `schema.sql` y `readonly-role.sql` en
      Supabase, correr `npm run seed -w backend`, y verificar las 5 tools con
      `npm run inspect -w mcp-server` contra datos reales.

## Fase 2 — Contratos compartidos (`packages/wms-contracts`) ✅

Objetivo: una sola fuente de verdad para las formas de salida.

- [x] Crear workspace `packages/wms-contracts` (agregar `packages/*` a `workspaces`).
- [x] Mover `apps/mcp-server/src/schemas.ts` ahí; exportar schemas **y** tipos inferidos.
- [x] Exportar el mapa `toolName → schema` (lo usa la UI para elegir componente y validar).
- [x] `mcp-server` importa del paquete y `web` lo declara como dependencia (se usa en Fase 4); build en orden correcto (contracts primero, vía `pre*` scripts y `npm run build`).
- [x] Test: cada schema acepta un fixture válido y rechaza uno inválido.

**Aceptación:** cambiar un campo en el schema rompe el tipado tanto del servidor como de la UI.

## Fase 3 — Backend como cliente MCP (`apps/backend`) ✅

- [x] Verificado: `ai@5` NO incluye cliente MCP; se usa `@ai-sdk/mcp@0.0.50` (dist-tag `ai-v5`),
      `experimental_createMCPClient` con transporte `{ type: 'http' }`.
- [x] Crear `lib/mcp.ts`: cliente MCP por HTTP (`MCP_SERVER_URL`, `MCP_AUTH_TOKEN`), con reintento y timeout.
- [x] En `chat/stream.ts`, reemplazar `import { tools }` por `await mcpClient.tools()`; cerrar el cliente en
      `onFinish`/`onError` (o reutilizar conexión con healthcheck).
- [x] Hacer que el modelo reciba el resumen de texto y la UI el `structuredContent` completo (evitar gastar
      tokens en tablas grandes).
- [x] Distinguir errores: "MCP caído" vs "modelo falló" vs "herramienta devolvió error".
- [x] Eliminados `apps/backend/src/tools/` y el scaffold tRPC. Se conservan `lib/db.ts` y `routes/data.ts`
      (alimentan las tablas de datos de la UI y el seed).
- [x] Actualizar el prompt de sistema para describir las herramientas MCP y el uso de componentes.
- [x] Ajustar tests de `chat/stream.test.ts` (servidor MCP en memoria + modelo simulado; sin red ni Groq).

**Aceptación:** el chat existente funciona igual, pero el backend ya no contiene definiciones de tools.

## Fase 4 — UI generativa (`apps/web`) ✅

> `apps/web/AGENTS.md`: este Next.js (16.x) tiene cambios incompatibles. Leer
> `node_modules/next/dist/docs/` antes de tocar rutas, proxy o convenciones.

- [x] `copilot-sidebar.tsx` recorre `message.parts` en orden: texto → markdown, tool → componente. Las tools MCP
      llegan como partes `dynamic-tool` (también se aceptan `tool-<nombre>`); estados `input-streaming`,
      `input-available`, `output-available`, `output-error`, y `isError` del `CallToolResult` (`lib/tool-parts.ts`).
- [x] Registro `tool → componente` en `components/generative/tool-result.tsx`, tipado contra `wms-contracts`;
      `structuredContent` se valida con `parseToolOutput` (`safeParse`) y si no cumple el contrato no se pinta:

  | Tool                       | Componente                                                                       |
  | -------------------------- | -------------------------------------------------------------------------------- |
  | `get_stock`                | `StockCard`: tarjeta con barra de nivel vs. umbral (`role="meter"`)              |
  | `get_top_selling_products` | `TopSellersChart`: barras horizontales D3 (nombre sobre la barra: cabe en 280px) |
  | `get_low_stock_items`      | `LowStockTable`: `DataTable` compacta, más urgentes primero, badges de severidad |
  | `get_all_stock`            | `AllStockTable`: `DataTable` compacta, ordenable y con búsqueda                  |
  | `get_stock_history`        | `StockHistoryChart`: línea D3 con tooltip (puntero y flechas), badge "Estimado"  |

- [x] Estados de carga (skeleton), vacío (SKU inexistente, sin ventas, nada bajo el umbral) y error con
      reintento (`regenerate`); el detalle técnico del error queda plegado en "Detalles".
- [x] Interactividad: clic/Enter en una barra o en el botón de tendencia de una fila/tarjeta envía la pregunta de
      seguimiento ("Muestra la tendencia de SKU-X en los últimos 30 días"); deshabilitado mientras responde.
- [x] Accesibilidad: gráficos `role="img"` con `<title>`/`<desc>` y tabla alternativa `sr-only`; barras como
      botones con foco visible; colores por variables de tema (modo oscuro).
- [x] Responsive: `DataTable` gana `variant="compact"` (siempre tabla, densa) y los gráficos siguen el ancho del
      panel con `ResizeObserver`. E2E verifica que no haya scroll horizontal en escritorio ni en móvil.
- [x] i18n: `Dashboard.copilot.tools.*` en `messages/en.json` y `messages/es.json`; nueva sugerencia de tendencia.
- [x] Los mensajes con solo tool calls ya se muestran (componente visible mientras llega el texto); se siguen
      ocultando los mensajes vacíos.
- [ ] (Stretch, pendiente) Tool de escritura `create_reorder_request` con tarjeta de confirmación
      (human-in-the-loop, `addToolResult`) y rol de BD separado con permiso mínimo.

**Aceptación:** "¿qué está bajo el umbral?" muestra una tabla en vivo; "tendencia de SKU-1001" muestra un
gráfico; ninguno depende de que el modelo transcriba los datos.

## Fase 5 — Calidad y pruebas ✅

- [x] Servidor MCP (`server.test.ts`, 25 pruebas): cada tool, validación de entrada (rangos, `sortBy` fuera del
      enum, `null` de Groq) y errores de BD. Cambio de comportamiento: un fallo de BD ahora devuelve un error de tool
      genérico (`isError`) y el detalle (host, rol, SQL) solo se registra en el servidor.
- [x] Integración contra Postgres real (`integration.test.ts`): las 5 tools + resource sobre datos del seed,
      conectado como `wms_mcp_ro`, y comprobación de que el rol no puede escribir. Se salta sin
      `WMS_IT_DATABASE_URL`; `scripts/setup-it-db.sh` prepara la BD (schema, rol, seed). `SUPABASE_DB_SSL=false`
      permite Postgres sin TLS.
- [x] Backend (`chat/mcp-e2e.test.ts`): cliente MCP real ↔ app HTTP real de `apps/mcp-server` (Bearer incluido)
      con BD falsa y modelo simulado; cubre token inválido (503) y fallo de BD sin filtrar detalles.
      `apps/mcp-server/src/http.ts` se separó en `app.ts` (`createHttpApp`) para poder probarlo.
- [x] Web: `lib/tool-parts.test.ts` y `components/generative/tool-result.test.tsx` (Testing Library + jsdom) con
      fixtures por tool (`src/test/tool-fixtures.ts`), incluidos datos que rompen el contrato.
- [x] E2E (Playwright, `apps/web/e2e`): backend falso interceptado en el navegador con el mismo formato de stream
      que `/api/chat` (LLM simulado); escritorio y móvil, contra el build de producción (con `next dev` los
      clics en móvil se colgaban de forma intermitente). `npm run test:e2e`.
- [x] Evals (`apps/backend/evals`, `npm run evals -w backend`): 14 preguntas EN/ES con tool y argumentos esperados,
      mismo prompt y modelo que producción; falla bajo 85 %. Manual: requiere `GROQ_API_KEY` y el MCP corriendo.
      **Pendiente:** primera corrida real.
- [x] CI (`.github/workflows/ci.yml`): lint + build + tests de todos los workspaces; integración con servicio
      `postgres:16`; Playwright. En cada PR y push a `main`.

## Fase 6 — Seguridad y observabilidad ✅

Detalle permanente en [`docs/SECURITY.md`](SECURITY.md).

- [x] Secretos solo en el servidor: `GROQ_API_KEY`, `MCP_AUTH_TOKEN`, credenciales de BD. Nada con
      prefijo `NEXT_PUBLIC_` salvo URLs públicas (`BACKEND_URL`, `BASE_URL`); CI falla si aparece otro.
- [x] Rotación documentada de `MCP_AUTH_TOKEN`, de la contraseña del rol `wms_mcp_ro` y de `GROQ_API_KEY`.
- [x] CORS del backend restringido a `CORS_ORIGIN` (lista separada por comas; obligatorio con
      `NODE_ENV=production`); `MCP_ALLOWED_ORIGINS` vacío en producción.
- [x] Rate limiting por IP en `/api/chat` (10/min y 200/día) y en `/api/*` (120/min) con `express-rate-limit`,
      `TRUST_PROXY` para IP real detrás de proxy; cuerpo ≤ 1 MB y ≤ 50 mensajes; tope de pasos `stepCountIs(5)`.
      La UI muestra mensajes localizados para 429 y 503 (`lib/chat-error.ts`). `createApp` en `src/app.ts`.
- [x] Prompt injection: el prompt de sistema declara los resultados de tools como datos; tools de solo lectura,
      rol sin escritura, sin SQL libre, Markdown sin HTML crudo.
- [x] Logs JSON estructurados en ambos servicios (`lib/log.ts`): petición, tool, duración, error, tokens por turno;
      `X-Request-Id` se genera en el backend y se reenvía al MCP. Sin texto de mensajes, argumentos ni secretos.
- [x] `/health` (vida) y `/health/ready` (backend → MCP → BD) en ambos servicios.
- [ ] Alertas de uptime sobre `GET <backend>/health/ready`: documentadas; se crean al desplegar (Fase 7).
- [x] `npm audit`: corregidos body-parser, qs, cross-spawn, source-map-js y Next 16.2.7 → 16.5.1 (críticos).
      Aceptados y documentados: `zod` 3 (requiere zod 4) y `@fastify/busboy` (requiere `ai` 6).
      Versiones exactas fijadas: `@modelcontextprotocol/sdk` 1.32.2, `ai` 5.0.245, `@ai-sdk/mcp` 0.0.50,
      `@ai-sdk/groq` 2.0.49, `@ai-sdk/react` 2.0.248.

## Fase 7 — Despliegue a producción

- [ ] Crear el monitor de uptime (ver `docs/SECURITY.md`, "Health checks and alerts").
- [ ] Servicios: `web` (Vercel o similar), `backend` y `mcp-server` (Railway/Fly/Render), BD en Supabase.
- [ ] Variables de entorno por servicio (ver tabla abajo), cargadas en el proveedor, no en el repo.
- [ ] Aplicar `schema.sql`, `readonly-role.sql` y seed en la BD de producción (o datos demo claramente marcados).
- [ ] Red: el backend llega al MCP por URL con Bearer; el MCP no es público sin token.
- [ ] Cold starts: extender `slow-server-notice` para cubrir también el MCP; considerar mantener una
      instancia caliente.
- [ ] Dominio, HTTPS y CORS finales; reemplazar `https://your-deployment-url.example.com` del README.
- [ ] Smoke test post-despliegue: las 5 preguntas de ejemplo del README y una conexión desde Claude Desktop.
- [ ] Plan de rollback: redeploy de la versión anterior de cada servicio; las migraciones de BD son aditivas.

| Servicio   | Variables                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| web        | `NEXT_PUBLIC_BACKEND_URL`                                                                                                                         |
| backend    | `GROQ_API_KEY`, `MCP_SERVER_URL`, `MCP_AUTH_TOKEN`, `CORS_ORIGIN`, `PORT`, `NODE_ENV=production`, `TRUST_PROXY`, `SUPABASE_DB_*` (rutas `/api/*`) |
| mcp-server | `SUPABASE_DB_*` (rol `wms_mcp_ro`), `MCP_AUTH_TOKEN`, `MCP_PORT`, `MCP_ALLOWED_ORIGINS`, `TRUST_PROXY`                                            |

## Fase 8 — Cierre (último paso)

Cuando todas las fases anteriores estén completas y desplegadas:

- [ ] Escribir `docs/MCP.md` (documentación permanente) con: qué es el MCP y por qué se eligió frente a tools
      en proceso (ADR corto); diagrama de arquitectura; catálogo de tools/resources/prompts con entradas y
      salidas; flujo de una petición de principio a fin (modelo → cliente MCP → servidor → BD → UI);
      cómo ejecutarlo en local, con MCP Inspector y con Claude Desktop; modelo de seguridad; cómo añadir una
      nueva tool y su componente; limitaciones conocidas (p. ej. historial estimado).
- [ ] Actualizar `README.md` y `SPEC.md` (hoy desfasados: marcan como pendiente lo ya hecho) y enlazar `docs/MCP.md`.
- [ ] **Eliminar `docs/MCP_IMPLEMENTATION_PLAN.md`** (este archivo) en el mismo commit.

## 9. Riesgos

| Riesgo                                             | Mitigación                                                        |
| -------------------------------------------------- | ----------------------------------------------------------------- |
| API MCP del AI SDK distinta a lo esperado          | Verificar en `node_modules` antes de la Fase 3                    |
| Llama/GPT-OSS envían `null` o argumentos inválidos | Schemas `nullish()`, validación zod, evals (Fase 5)               |
| Cold start del MCP rompe la experiencia            | Aviso en UI + instancia caliente                                  |
| Datos de herramientas con instrucciones maliciosas | Tools solo lectura, rol de BD mínimo, sin SQL libre               |
| Historial de stock engañoso                        | Etiquetar "estimado" en tool y UI; ledger real como mejora futura |

## 10. Checklist final de producción

- [ ] CI verde en `main` (lint, build, tests de todos los workspaces).
- [ ] Sin secretos en el repo ni en variables `NEXT_PUBLIC_*` (excepto la URL pública del backend).
- [ ] MCP protegido con token y BD con rol de solo lectura.
- [ ] Las 5 tools verificadas con datos reales y con MCP Inspector.
- [ ] Cada tool renderiza su componente, con estados de carga, vacío y error.
- [ ] README con URL real, GIF de demostración y sección "Conéctalo a Claude Desktop".
- [ ] Smoke test de producción superado y rollback probado.
- [ ] Este plan reemplazado por `docs/MCP.md`.
