# Plan de implementación: WMS Copilot con servidor MCP propio y UI generativa

> **Documento temporal.** Es la hoja de ruta de la migración. El **último paso (Fase 8)** es eliminarlo o
> reemplazarlo por la documentación permanente de cómo funciona el MCP. Marcar cada casilla al terminar.

## 0. Objetivo y criterios de éxito

Convertir el copiloto de bodega en un producto full-stack de IA con:

1. Un **servidor MCP propio** (TypeScript, SDK oficial) que expone herramientas reales sobre PostgreSQL.
2. Un **backend cliente MCP** que orquesta el modelo (Groq vía AI SDK) usando esas herramientas.
3. Una **UI Next.js con interfaces generativas**: cada llamada a herramienta se renderiza como un componente
   (tarjeta, tabla, gráfico D3) en tiempo real, no solo como texto.
4. Despliegue en producción con autenticación, observabilidad y pruebas automatizadas.

**Listo para producción significa:** todas las fases completas, el checklist de la sección 10 en verde, CI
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

| Fase | Descripción | Estado |
| --- | --- | --- |
| 1 | Servidor MCP (`apps/mcp-server`) | ✅ Hecha (rama `claude/mcp-server`) |
| 2 | Contratos compartidos | ✅ |
| 3 | Backend como cliente MCP | ✅ |
| 4 | UI generativa | ⬜ |
| 5 | Calidad y pruebas | ⬜ |
| 6 | Seguridad y observabilidad | ⬜ |
| 7 | Despliegue a producción | ⬜ |
| 8 | Cierre: documentación del MCP y borrado de este plan | ⬜ |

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

## Fase 4 — UI generativa (`apps/web`)

> `apps/web/AGENTS.md`: este Next.js (16.x) tiene cambios incompatibles. Leer
> `node_modules/next/dist/docs/` antes de tocar rutas, proxy o convenciones.

- [ ] En `copilot-sidebar.tsx` iterar `message.parts` (hoy solo se lee `type === 'text'`). Manejar partes
      `tool-<nombre>` y sus estados: `input-streaming`, `input-available`, `output-available`, `output-error`.
- [ ] Registro `tool → componente` en `components/generative/` con validación `safeParse` del contrato:

  | Tool | Componente |
  | --- | --- |
  | `get_stock` | Tarjeta de producto con barra de nivel vs. umbral |
  | `get_top_selling_products` | Gráfico de barras D3 |
  | `get_low_stock_items` | Tabla con badges de severidad (reutiliza `data-table`) |
  | `get_all_stock` | Tabla ordenable |
  | `get_stock_history` | Gráfico de línea D3 con tooltip (marcar "estimado") |

- [ ] Estados de carga (skeleton), vacío ("sin resultados") y error con reintento.
- [ ] Interactividad: clic en fila/barra envía un mensaje de seguimiento (ej. historial del SKU).
- [ ] Accesibilidad: gráficos con `aria-label`/tabla alternativa, foco y contraste en modo oscuro.
- [ ] Responsive: los componentes caben en la barra lateral redimensionable y en móvil.
- [ ] i18n: textos nuevos en `messages/en.json` y `messages/es.json`.
- [ ] Mantener `useChat` con el filtro de mensajes sin texto, pero mostrar el componente mientras llega el texto.
- [ ] (Stretch) Tool de escritura `create_reorder_request` con tarjeta de confirmación (human-in-the-loop,
      `addToolResult`) y rol de BD separado con permiso mínimo.

**Aceptación:** "¿qué está bajo el umbral?" muestra una tabla en vivo; "tendencia de SKU-1001" muestra un
gráfico; ninguno depende de que el modelo transcriba los datos.

## Fase 5 — Calidad y pruebas

- [ ] Servidor MCP: pruebas de cada tool, de validación de entrada y de errores de BD (ya parcial).
- [ ] Prueba de integración contra Postgres real (contenedor en CI) con el seed.
- [ ] Backend: prueba end-to-end cliente MCP ↔ servidor MCP en memoria.
- [ ] Web: pruebas de componentes con fixtures por tool, incluidos datos inválidos.
- [ ] E2E (Playwright): pregunta → componente renderizado, con LLM simulado para determinismo.
- [ ] Evals ligeros del modelo: 10–15 preguntas con la herramienta esperada; correr manualmente antes de
      cada release (Groq/Llama pueden enviar `null` o argumentos erróneos).
- [ ] CI (GitHub Actions): `lint`, `build`, `test` de todos los workspaces en cada PR.

## Fase 6 — Seguridad y observabilidad

- [ ] Secretos solo en el servidor: `GROQ_API_KEY`, `MCP_AUTH_TOKEN`, credenciales de BD. Nada con
      prefijo `NEXT_PUBLIC_` salvo la URL pública del backend.
- [ ] Rotación documentada de `MCP_AUTH_TOKEN` y de la contraseña del rol `wms_mcp_ro`.
- [ ] CORS del backend restringido al dominio de producción; `MCP_ALLOWED_ORIGINS` vacío (el MCP no se
      consume desde navegador).
- [ ] Rate limiting y límite de tamaño en `/api/chat`; tope de pasos del agente (`stepCountIs`).
- [ ] Protección contra prompt injection: los datos devueltos por tools se tratan como datos; las tools son
      de solo lectura; sin tools que ejecuten texto del modelo como SQL.
- [ ] Logs estructurados con id de petición: tool llamada, duración, error (sin datos sensibles).
- [ ] Endpoints `/health` en backend y MCP; alertas de uptime.
- [ ] Revisar dependencias (`npm audit`) y fijar versiones del SDK MCP y del AI SDK.

## Fase 7 — Despliegue a producción

- [ ] Servicios: `web` (Vercel o similar), `backend` y `mcp-server` (Railway/Fly/Render), BD en Supabase.
- [ ] Variables de entorno por servicio (ver tabla abajo), cargadas en el proveedor, no en el repo.
- [ ] Aplicar `schema.sql`, `readonly-role.sql` y seed en la BD de producción (o datos demo claramente marcados).
- [ ] Red: el backend llega al MCP por URL con Bearer; el MCP no es público sin token.
- [ ] Cold starts: extender `slow-server-notice` para cubrir también el MCP; considerar mantener una
      instancia caliente.
- [ ] Dominio, HTTPS y CORS finales; reemplazar `https://your-deployment-url.example.com` del README.
- [ ] Smoke test post-despliegue: las 5 preguntas de ejemplo del README y una conexión desde Claude Desktop.
- [ ] Plan de rollback: redeploy de la versión anterior de cada servicio; las migraciones de BD son aditivas.

| Servicio | Variables |
| --- | --- |
| web | `NEXT_PUBLIC_BACKEND_URL` |
| backend | `GROQ_API_KEY`, `MCP_SERVER_URL`, `MCP_AUTH_TOKEN`, `CORS_ORIGIN`, `PORT` |
| mcp-server | `SUPABASE_DB_*` (rol `wms_mcp_ro`), `MCP_AUTH_TOKEN`, `MCP_PORT`, `MCP_ALLOWED_ORIGINS` |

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

| Riesgo | Mitigación |
| --- | --- |
| API MCP del AI SDK distinta a lo esperado | Verificar en `node_modules` antes de la Fase 3 |
| Llama/GPT-OSS envían `null` o argumentos inválidos | Schemas `nullish()`, validación zod, evals (Fase 5) |
| Cold start del MCP rompe la experiencia | Aviso en UI + instancia caliente |
| Datos de herramientas con instrucciones maliciosas | Tools solo lectura, rol de BD mínimo, sin SQL libre |
| Historial de stock engañoso | Etiquetar "estimado" en tool y UI; ledger real como mejora futura |

## 10. Checklist final de producción

- [ ] CI verde en `main` (lint, build, tests de todos los workspaces).
- [ ] Sin secretos en el repo ni en variables `NEXT_PUBLIC_*` (excepto la URL pública del backend).
- [ ] MCP protegido con token y BD con rol de solo lectura.
- [ ] Las 5 tools verificadas con datos reales y con MCP Inspector.
- [ ] Cada tool renderiza su componente, con estados de carga, vacío y error.
- [ ] README con URL real, GIF de demostración y sección "Conéctalo a Claude Desktop".
- [ ] Smoke test de producción superado y rollback probado.
- [ ] Este plan reemplazado por `docs/MCP.md`.
