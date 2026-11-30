import { Hono } from 'hono'
import { z } from 'zod'
import { requireAuth, type AuthVariables } from './auth-middleware.js'
import { managedResourceContext, resourceErrorResponse } from './managed-resource-context.js'
import { saveStructure, saveStructureBodySchema } from './save-structure.js'

export const saveStructureRoutes = new Hono<{ Variables: AuthVariables }>()

saveStructureRoutes.post('/drafts/:draftId/save-structure', requireAuth, async (c) => {
  try {
    const body = saveStructureBodySchema.parse(await c.req.json())
    const context = await managedResourceContext(c)
    const result = await saveStructure(context, body)
    return c.json(result)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return c.json(
        { error: '结构保存请求无效', code: 'VALIDATION_FAILED', details: { issues: error.issues } },
        400,
      )
    }
    return resourceErrorResponse(error, c)
  }
})
