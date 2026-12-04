import { generateText, Output } from 'ai'
import { NextResponse } from 'next/server'
import { z } from 'zod'

const MODEL_ID = 'google/gemini-3-flash'
const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const MAX_ITEMS = 30

const requestSchema = z.object({
  image: z.string().regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/),
  catalog: z.array(z.object({ id: z.number().int(), name: z.string().max(160) })).max(300),
})

const recognitionSchema = z.object({
  transcript: z
    .string()
    .max(4000)
    .describe('Texto visible transcrito tal como aparece, línea por línea. Cadena vacía si no hay texto.'),
  items: z
    .array(
      z.object({
        name: z.string().describe('Nombre del producto en español, tal como se pide o se ve.'),
        quantity: z.number().int().min(1).max(50).describe('Cantidad indicada. Si no hay cantidad, 1.'),
        brand: z.string().nullable().describe('Marca visible. Usa null si no se distingue.'),
        description: z.string().describe('Descripción breve del producto en español, sin emojis.'),
        useCase: z.string().describe('Para qué sirve el producto, en español.'),
        catalogId: z
          .number()
          .int()
          .nullable()
          .describe('id del catálogo si el producto corresponde a uno de la lista; null si no.'),
        confidence: z.number().min(0).max(1).describe('Qué tan seguro estás de la identificación, de 0 a 1.'),
      }),
    )
    .max(MAX_ITEMS),
})

export async function POST(request: Request) {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 })
  }

  const { image, catalog } = parsed.data
  const [header, base64] = image.split(',')
  const bytes = Buffer.from(base64, 'base64')
  if (bytes.byteLength > MAX_IMAGE_BYTES) {
    return NextResponse.json({ error: 'La imagen supera 4 MB.' }, { status: 413 })
  }

  const mediaType = header.slice('data:'.length, header.indexOf(';'))
  const catalogList = catalog.length ? catalog.map((item) => `- id ${item.id}: ${item.name}`).join('\n') : '(sin catálogo)'

  try {
    const { output } = await generateText({
      model: MODEL_ID,
      output: Output.object({ schema: recognitionSchema }),
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Eres el asistente de reconocimiento de UTILMAX, una librería de útiles escolares. La foto puede ser una lista de útiles escrita a mano o impresa en papel, o una foto de productos.

1. En "transcript" transcribe todo el texto visible, línea por línea, tal como aparece. Si no hay texto, deja "".
2. En "items" devuelve un elemento por cada producto pedido o visible. Si la línea indica cantidad (por ejemplo "2 cuadernos" o "x3"), usa esa cantidad; si no, usa 1. No inventes productos que no aparezcan en la imagen.
3. Responde en español y sin emojis. Si una marca no se lee con claridad, usa null. Si no estás seguro de una identificación, baja la confianza.
4. Si el producto corresponde a un artículo del catálogo, devuelve su id en catalogId; si no, usa null.

Catálogo:
${catalogList}

Si la imagen no contiene productos ni texto útil, devuelve transcript vacío e items vacío.`,
            },
            { type: 'file', data: bytes, mediaType },
          ],
        },
      ],
    })

    return NextResponse.json(output)
  } catch (error) {
    console.error('Product recognition failed', error)
    return NextResponse.json({ error: 'No pudimos analizar la imagen.' }, { status: 502 })
  }
}
