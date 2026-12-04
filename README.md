# UTILMAX

Tienda web móvil de útiles escolares (prototipo de interacción hombre-máquina). Catálogo, carrito, pago con Yape/Plin o contra entrega, escáner de listas con IA y panel de accesibilidad.

## Stack

- Next.js 16 (App Router), React 19, TypeScript
- Tailwind CSS 4, shadcn, lucide-react
- AI SDK (`ai`) + Vercel AI Gateway, modelo `google/gemini-3-flash`
- zod (validación), fuse.js (búsqueda difusa), tesseract.js (OCR local)
- pnpm

## Requisitos

- Node.js 20+
- pnpm
- Clave de Vercel AI Gateway (solo para el escáner)

## Instalación

```bash
pnpm install
```

Crea `.env.local` solo si usarás el reconocimiento con IA:

```env
AI_GATEWAY_API_KEY=tu_clave
```

El OCR local funciona sin esta clave. En Vercel no hace falta: el Gateway se autentica solo.

## Scripts

| Comando      | Acción                     |
|--------------|----------------------------|
| `pnpm dev`   | Desarrollo en `localhost:3000` y red local |
| `pnpm build` | Build de producción        |
| `pnpm start` | Sirve el build en la red local |

## Estructura

```
app/
  page.tsx                       App completa: pantallas, catálogo (33 productos), carrito, pedidos y checkout
  layout.tsx                     Layout raíz; Vercel Analytics solo en producción
  globals.css                    Estilos y temas (claro/oscuro, modo lectura)
  api/recognize-product/route.ts Endpoint POST del escáner IA
components/
  ai-scanner.tsx                 Cámara / galería → IA → sugerencias para el carrito
  accessibility-panel.tsx        Talkback, lectura de pantalla y modo lectura
  ui/button.tsx                  Botón shadcn
lib/utils.ts                     Helper `cn()`
public/                          Íconos y placeholders
data/                            Documento del proyecto (.docx)
```

## Funcionalidades

**Navegación.** Una sola página con estado `screen`: `home`, `catalog`, `detail`, `cart`, `checkout`, `success`, `scanner`, `login`, `register`, `profile`, `orders` y `order-detail`. El login es demo y los pedidos se guardan localmente en el navegador.

**Catálogo.** Filtro por categoría y búsqueda por nombre. Precios en soles (S/).

**Checkout.**
- Yape/Plin: muestra QR y número; exige subir comprobante para confirmar.
- Contra entrega: confirma directo.
- El comprobante no se envía a ningún servidor; solo marca el paso como hecho.

**Escáner IA** (`components/ai-scanner.tsx` → `/api/recognize-product`).
1. Captura con la cámara trasera o sube imagen de galería.
2. Redimensiona a máx. 1600 px y la envía en JPEG junto con el catálogo (`id`, `name`).
3. El modelo transcribe el texto y devuelve productos con cantidad, marca, descripción, uso, `catalogId` y confianza.
4. El cliente asigna producto del catálogo: usa `catalogId` si es válido; si no, busca con fuse.js (umbral 0.3). Ítems con confianza < 0.5 no se sugieren.
5. Si la IA falla, tesseract.js lee la imagen localmente en el navegador.
6. Si el OCR tampoco encuentra texto, el usuario puede escribir la lista manualmente.
7. El usuario marca qué agregar al carrito.

**API `POST /api/recognize-product`**

Entrada:
```json
{ "image": "data:image/jpeg;base64,...", "catalog": [{ "id": 1, "name": "Cuaderno espiral A4" }] }
```
- Formatos: jpeg, png, webp. Máx. 4 MB. Catálogo máx. 300 ítems.

Salida:
```json
{ "transcript": "2 cuadernos...", "items": [{ "name": "...", "quantity": 2, "brand": null, "description": "...", "useCase": "...", "catalogId": 1, "confidence": 0.9 }] }
```
- Máx. 30 ítems. Errores: `400` solicitud inválida, `413` imagen > 4 MB, `502` falla del modelo.

**Accesibilidad** (botón flotante).
- Talkback: lee en voz alta (es-PE) el elemento enfocado.
- Leer pantalla: lee todo el contenido de `<main>`.
- Modo lectura: agrega la clase `reading-mode` al `<html>`.
- Usa la Web Speech API del navegador.

**Tema.** Modo claro/oscuro desde la barra superior.

**Perfil y pedidos.** La cuenta demo es `ana.torres@utilmax.demo` con contraseña `Utilmax2026!`. Cada compra confirmada crea un pedido con código, fecha, estado, método de pago, total y productos; el historial se conserva en `localStorage`.

**Acceso desde celular o tablet en la misma red.** Ejecuta `pnpm dev` y abre la IP que muestre tu laptop, por ejemplo:

```text
http://10.184.165.119:3000
```

El servidor escucha en `0.0.0.0` y `next.config.mjs` permite el origen de desarrollo de esa red.

## Limitaciones

- Sin base de datos, autenticación real ni pasarela de pago.
- Número de Yape y QR son de demostración.
- `next.config.mjs` ignora errores de TypeScript en el build e imágenes sin optimizar.
- Imágenes de productos cargadas desde Wikimedia/Unsplash (requiere internet).
