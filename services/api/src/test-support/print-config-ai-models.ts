import { appConfig } from '../config.js'

process.stdout.write(
  JSON.stringify({
    aiModel: appConfig.aiModel,
    aiOutlineModel: appConfig.aiOutlineModel,
  }),
)
