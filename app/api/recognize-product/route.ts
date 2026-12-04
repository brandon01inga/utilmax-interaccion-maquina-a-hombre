import { generateText, Output } from 'ai'
import { NextResponse } from 'next/server'
import { z } from 'zod'

const MODEL_ID = 'google/gemini-3-flash'
const MAX_IMAGE_BYTES = 4 * 1024 * 1024

const requestSchema = z.object({
  image: z.string().regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/),
  catalog: z.array(z.object({ id: z.number().int(), name: z.string().max(160) })).max(300),
})

const recognitionSchema = z.object({
  products: z
    .array(
      z.object({
        name: z.string().describe('Nombre corto del producto en español.'),
        brand: z.string().nullable().describe('Marca visible en el empaque. Usa null si no se distingue.'),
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
    .max(8),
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
  const catalogList = catalog.length
    ? catalog.map((item) => `- id ${item.id}: ${item.name}`).join('\n')
    : '(sin catálogo)'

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
              text: `Eres el asistente de reconocimiento de UTILMAX, una librería de útiles escolares. Identifica cada producto visible en la foto (cuadernos, lapiceros, colores, plumones, papel, mochilas, etc.). Responde en español. Si una marca no se lee con claridad, usa null. No inventes datos: si no estás seguro, baja la confianza.

Si un producto corresponde a un artículo de este catálogo, devuelve su id en catalogId; si no, usa null:
${catalogList}

Si la imagen no contiene productos reconocibles, devuelve una lista vacía.`,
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
