import { createHash,randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { BlockNode } from '@olps/domain'
import { loadBlockRegistry,loadSiteModel } from '@olps/render'
import { completeJson } from '../ai-client.js'
import { appConfig } from '../config.js'
import { ContentError,readContent,saveContentBatch,withContentTransaction,type ManagedContent,type ContentContext,type ContentKind } from '../content-sandbox.js'
import { appendJobEvent,migrateJobEvents } from './events.js'
import { jobRequestSchema,jobTypes,validateGeneratedContent,nodeRequestSchema,type CmsJobType,type CmsJobRequest,type GenerationNodeRequest } from './schema.js'
import { assertDraftOrdinaryEditAllowed } from '../draft-ordinary-edit-guard.js'
import { promoteKnowledgeAssets } from '../promote-knowledge-assets.js'
import { contentNodeId, persistGeneratedNode } from './persist-generated-node.js'
import { sourceHashFor,canonicalJson } from './source-hash.js'
import {
  ensureProposedSiteStructure,
  proposeSiteStructureRules,
  summarizeExistingCollections,
  summarizeExistingPages,
} from './propose-site-structure.js'
import { shellContentFromNode } from './shell-content.js'
import { normalizeSpecialPageSlug } from './normalize-special-page-slug.js'
import { ensureLocaleSchemaVersion } from './ensure-locale-schema-version.js'
import { shapeExamplesForFields } from './field-shape-examples.js'
import { finalizeGeneratedBlockProps,shouldRetryBlockValidation } from './generate-block.js'
import { buildGeneratedLinkIndex } from './resolve-generated-links.js'
import {
  BLOCK_GENERATION_SHAPE_REMINDER,
  LOCALE_SHELL_GENERATION_SHAPE_REMINDER,
  SEO_GENERATION_SHAPE_REMINDER,
  TRANSLATE_LOCALE_SHAPE_REMINDER,
  buildBlockPromptContext,
  buildGenerationLinkTargets,
  buildLocaleShellPromptContext,
  buildOutlinePromptContext,
  buildSeoPromptContext,
  buildTranslatePromptContext,
  pageRoleFromContent,
  type BlockPromptField,
} from './generation-prompt-context.js'
import { applyTranslatedLocale } from './apply-translated-locale.js'
import { normalizeLocaleShellOutput } from './normalize-locale-shell-output.js'
import type { KnowledgeAssetSnapshot } from './associate-knowledge-assets.js'
import {
  emptyJobKnowledgeBundle,
  loadJobKnowledgeByDocumentIds,
  resolveJobKnowledgeForGeneration,
  type JobKnowledgeBundle,
} from './resolve-job-knowledge.js'
import {
  assertGenerationMediaRefs,
  contentCloneForMediaSchemaValidation,
  filterOutlineBlocksForAvailableMedia,
  mediaGuidanceForPrompt,
} from './generation-media-policy.js'
import { runPageScore } from '../page-scoring/run-page-score.js'
import { ensureFixedStringsTranslated } from './fixed-strings-translation.js'

type Snapshot={content:ManagedContent;revision:string}
type JobSnapshot={
  input:CmsJobRequest
  targets:Snapshot[]
  knowledge:Array<{documentId:string;title:string;content:string}>
  knowledgeAssets:KnowledgeAssetSnapshot[]
  /** 文档 → 关联 assetId，供按节点裁剪素材 */
  assetOwnership:Record<string,string[]>
}

function readerFor(context:ContentContext){return {readText:async(file:string)=>(await context.workspace.readFile(file)).toString(),list:async(directory:string)=>{
  const files=await context.workspace.listFiles(directory)
  return [...new Set(files.map(file=>file.slice(directory.length+1).split('/')[0]))].sort()
}}}

function canonical(value:unknown):string{
  return canonicalJson(value)
}

export async function submitCmsJob(context:ContentContext,type:CmsJobType,request:unknown,idempotencyKey:string):Promise<{jobId:string;type:CmsJobType;status:string}>{
  if(!jobTypes.includes(type)||!idempotencyKey||idempotencyKey.length>200)throw new ContentError('VALIDATION_FAILED')
  const input=jobRequestSchema.parse(request)
  if(input.draftId!==context.draftId)throw new ContentError('VALIDATION_FAILED')
  const client=await context.database.connect()
  try{await migrateJobEvents(client)}finally{client.release()}
  const hash=createHash('sha256').update(canonical(input)).digest('hex')
  const old=await context.database.query("SELECT j.*,r.request_hash FROM cms_job_requests r JOIN jobs j USING(job_id) WHERE r.user_id=$1 AND r.job_type=$2 AND r.idempotency_key=$3 AND j.created_at>NOW()-INTERVAL '24 hours'",[context.userId,type,idempotencyKey])
  if(old.rowCount){if(old.rows[0].request_hash!==hash)throw new ContentError('REVISION_CONFLICT');return {jobId:old.rows[0].job_id,type,status:old.rows[0].status}}
  const targets:Snapshot[]=[]
  if(input.target)targets.push(await readContent(context,input.target.ref,input.target.id,input.locale))
  if(['revise_node','rewrite_block','translate_node'].includes(type)&&!input.target)throw new ContentError('VALIDATION_FAILED',{field:'target'})
  if(type==='rewrite_block'&&!input.blockId)throw new ContentError('VALIDATION_FAILED',{field:'blockId'})
  if(['translate_node','translate_site'].includes(type)&&!input.targetLocale)throw new ContentError('VALIDATION_FAILED',{field:'targetLocale'})
  if(type==='generate_node'&&!input.node)throw new ContentError('VALIDATION_FAILED',{field:'node'})
  if((type==='generate_nodes'||type==='score_nodes'||type==='generate_seo')&&!input.nodes?.length)throw new ContentError('VALIDATION_FAILED',{field:'nodes'})
  const model=await loadSiteModel(readerFor(context))
  if(input.targetLocale&&!model.settings.locales.some(locale=>locale.code===input.targetLocale))throw new ContentError('VALIDATION_FAILED',{field:'targetLocale'})
  if(type.startsWith('translate_')&&input.targetLocale===model.settings.defaultLocale)throw new ContentError('VALIDATION_FAILED',{field:'targetLocale'})
  const sourceLocale=type.startsWith('translate_')?model.settings.defaultLocale:input.locale
  if(type==='translate_node'&&input.target&&sourceLocale!==input.locale)targets[0]=await readContent(context,input.target.ref,input.target.id,sourceLocale)
  if(type==='translate_site'||type==='generate_legal_pages'){
    for(const page of model.pages){
      if(type==='generate_legal_pages'&&!['privacy','terms','cookies'].includes(String(page.meta.role)))continue
      if(page.locales[sourceLocale])targets.push(await readContent(context,'page',page.meta.pageId,sourceLocale))
    }
    if(type==='translate_site')for(const collection of model.collections){
      if(collection.indexLocales[sourceLocale])targets.push(await readContent(context,'collection',collection.definition.collectionId,sourceLocale))
      for(const group of collection.groups)if(group.locales[sourceLocale])targets.push(await readContent(context,'group',group.meta.groupId,sourceLocale))
      for(const item of collection.items)if(item.locales[sourceLocale])targets.push(await readContent(context,'item',item.meta.itemId,sourceLocale))
    }
  }
  if(type==='translate_site'&&input.scope==='outdated'){
    for(let index=targets.length-1;index>=0;index--){
      const target=targets[index]
      const id=nodeId(target.content)
      let localized:Snapshot|undefined
      try{localized=await readContent(context,target.content.ref,id,input.targetLocale!)}catch(error){if(!(error instanceof ContentError&&error.code==='NOT_FOUND'))throw error}
      if(localized?.content.locale.sourceHash===sourceHashFor(target.content.locale))targets.splice(index,1)
    }
  }
  return withContentTransaction(context,false,async client=>{
    const row=await client.query('SELECT site_id FROM site_drafts WHERE draft_id=$1',[context.draftId])
    const siteId=row.rows[0].site_id
    // 仅当请求显式给出 knowledgeDocumentIds 时写入快照；否则执行时按节点要求检索知识库
    const requested=[...new Set(input.knowledgeDocumentIds??[])]
    const loaded=requested.length
      ? await loadJobKnowledgeByDocumentIds(client,siteId,requested,{requireAll:true})
      : emptyJobKnowledgeBundle()
    await client.query("DELETE FROM cms_job_requests r USING jobs j WHERE r.job_id=j.job_id AND r.user_id=$1 AND r.job_type=$2 AND r.idempotency_key=$3 AND j.created_at<=NOW()-INTERVAL '24 hours'",[context.userId,type,idempotencyKey])
    const concurrent=await client.query('SELECT j.*,r.request_hash FROM cms_job_requests r JOIN jobs j USING(job_id) WHERE r.user_id=$1 AND r.job_type=$2 AND r.idempotency_key=$3',[context.userId,type,idempotencyKey])
    if(concurrent.rowCount){if(concurrent.rows[0].request_hash!==hash)throw new ContentError('REVISION_CONFLICT');return {jobId:concurrent.rows[0].job_id,type,status:concurrent.rows[0].status}}
    const jobId=randomUUID()
    const snapshot:JobSnapshot={
      input,
      targets,
      knowledge:loaded.knowledge,
      knowledgeAssets:loaded.knowledgeAssets,
      assetOwnership:loaded.assetOwnership,
    }
    await client.query("INSERT INTO jobs(job_id,user_id,draft_id,site_id,type,status,request,created_at,updated_at) VALUES($1,$2,$3,$4,$5,'queued',$6,NOW(),NOW())",[jobId,context.userId,context.draftId,siteId,type,snapshot])
    await client.query('INSERT INTO cms_job_requests VALUES($1,$2,$3,$4,$5)',[jobId,context.userId,type,idempotencyKey,hash])
    await client.query("INSERT INTO job_events(job_id,event_id,type,payload) VALUES($1,1,'job_queued','{}')",[jobId])
    return {jobId,type,status:'queued'}
  })
}

function nodeId(content:ManagedContent):string{return contentNodeId(content)}
function newContent(node:NonNullable<CmsJobRequest['node']>,locale:string):ManagedContent{
  return shellContentFromNode(node,locale)
}

export const cmsJobSystemPrompt='你为企业网站生成内容。只返回指定结构的 JSON 对象。事实以用户提供的知识库为准，禁止编造资料之外的事实。媒体只能引用 knowledgeAssets 清单中的 assetId 或草稿已有 mediaId；knowledgeAssets 为空时禁止编造任何媒体 id，并避免含必填媒体的区块。按角色选用素材，禁止把 qr_code 等专用角色当作产品主图。fieldShapes 中带 <> 的字符串只是形状示例，禁止原样提交。保持对象标识、区块标识、区块类型和未要求修改的内容。使用指定语言，每页只有一个主标题，标题层级连续，搜索标题最多60个字符、摘要最多160个字符。模板已用对象 title 渲染 H1 的 page/item/group/collection：禁止再输出 level 1 的 core/heading；contact-info.heading 可空或与 title 不同。pageRole 为 home 或使用 no-chrome 一类无模板 H1 的页面：允许可见主标题（含 theme/hero）。richtext/link/media 必须符合 fieldShapes 示例形状。'
const system=cmsJobSystemPrompt

type PendingTarget={content:ManagedContent;revision:string|null;node?:NonNullable<CmsJobRequest['node']>}

export async function runCmsJob(context:ContentContext,jobId:string):Promise<void>{
  const started=await context.database.query("UPDATE jobs SET status='running',updated_at=NOW() WHERE job_id=$1 AND user_id=$2 AND draft_id=$3 AND status='queued' RETURNING *",[jobId,context.userId,context.draftId])
  if(!started.rowCount)return
  const job=started.rows[0]
  const snapshot=job.request as JobSnapshot
  const input=snapshot.input
  try{
    await withContentTransaction(context,false,async client=>{
      const row=await client.query('SELECT * FROM site_drafts WHERE draft_id=$1',[context.draftId])
      assertDraftOrdinaryEditAllowed(row.rows[0])
    })
    const reader=readerFor(context)
    const model=await loadSiteModel(reader)
    const pluginIds=Object.entries(model.plugins.plugins).filter(([,plugin])=>plugin.enabled).map(([id])=>id)
    const registry=await loadBlockRegistry(reader,{themeId:model.appearance.themeId,enabledPluginIds:pluginIds})
    const catalogue=registry.list().map(block=>({type:block.type,name:block.name,description:block.description,fields:block.fields,accepts:block.accepts}))
    const outlineCatalogue=registry.list().map(block=>({type:block.type,name:block.name,description:block.description,accepts:block.accepts,fieldTypes:block.fields.map(field=>field.type)}))
    const linkIndex=buildGeneratedLinkIndex(model,input.locale)
    const linkTargets=buildGenerationLinkTargets(model,input.locale)
    const siteId=String(job.site_id)
    const explicitBundle:JobKnowledgeBundle|null=(input.knowledgeDocumentIds?.length)
      ?{knowledge:snapshot.knowledge,knowledgeAssets:snapshot.knowledgeAssets,assetOwnership:snapshot.assetOwnership??{}}
      :null
    const existingPages=summarizeExistingPages(model,input.locale)
    const existingCollections=summarizeExistingCollections(model,input.locale)
    const siteStatus=JSON.stringify({
      existingPages:existingPages.map(page=>({pageId:page.pageId,title:page.title,role:page.role})),
      existingCollections:existingCollections.map(collection=>({
        collectionId:collection.collectionId,
        name:collection.name,
        prefix:collection.prefix,
        title:collection.title,
        levels:collection.levels.map(level=>level.name),
      })),
    })
    const knowledgeCache=new Map<string,JobKnowledgeBundle>()
    const knowledgeFor=async(title:string,requirements:string):Promise<JobKnowledgeBundle>=>{
      const cacheKey=`${title}\n${requirements}`
      const cached=knowledgeCache.get(cacheKey)
      if(cached)return cached
      const bundle=await resolveJobKnowledgeForGeneration({
        context,
        siteId,
        title,
        requirements,
        siteStatus,
        explicitBundle,
      })
      knowledgeCache.set(cacheKey,bundle)
      return bundle
    }
    const promptBase={request:input,company:model.settings.company,plugins:model.plugins,connectors:model.publishConfig.connectors,blocks:catalogue}
    if(job.type==='propose_site_structure'){
      await appendJobEvent(context.database,jobId,'job_started',{})
      const structureKnowledge=await resolveJobKnowledgeForGeneration({
        context,
        siteId,
        title:'',
        requirements:'',
        instruction:input.instruction??'',
        siteStatus,
        explicitBundle,
      })
      const result=await completeJson({system,user:JSON.stringify({
        ...promptBase,
        knowledge:structureKnowledge.knowledge,
        knowledgeAssets:structureKnowledge.knowledgeAssets,
        existingPages,
        existingCollections,
        structureRules:proposeSiteStructureRules,
        output:'{nodes:[{nodeId:UUID,ref:page|collection|group|item,title,requirements,collectionId?,meta:{role?}?,children?:nodes}]} 完整树，含必备页面、内容类型及其下级',
      })})
      const parsed=z.object({nodes:z.array(nodeRequestSchema)}).strict().parse(result)
      const structure={nodes:ensureProposedSiteStructure(parsed.nodes,existingPages,existingCollections)}
      await finishJob(context,jobId,structure)
      return
    }
    if(job.type==='score_nodes'){
      const flatten=(nodes:GenerationNodeRequest[]):GenerationNodeRequest[]=>nodes.flatMap(node=>[node,...flatten(node.children??[])])
      const requests=flatten(input.nodes!)
      if(new Set(requests.map(node=>node.nodeId)).size!==requests.length)throw new ContentError('VALIDATION_FAILED',{field:'nodeId'})
      await appendJobEvent(context.database,jobId,'job_started',{nodeTotal:requests.length})
      const completedIds:string[]=[]
      const failures:Array<{nodeId:string;error:string}>=[]
      for(const node of requests){
        await appendJobEvent(context.database,jobId,'node_started',{nodeId:node.nodeId})
        try{
          const existing=await readContent(context,node.ref,node.nodeId,input.locale)
          const scored=await runPageScore(context,{
            draftId:context.draftId,
            userId:context.userId,
            ref:node.ref,
            contentId:node.nodeId,
            locale:input.locale,
            revision:existing.revision,
            trigger:'manual_rescore',
          })
          if(scored.status==='failed'){
            const message=scored.error.trim()||'评分失败'
            failures.push({nodeId:node.nodeId,error:message})
            await appendJobEvent(context.database,jobId,'node_failed',{nodeId:node.nodeId,code:'VALIDATION_FAILED',error:message,details:{reportId:scored.reportId}})
            continue
          }
          completedIds.push(node.nodeId)
          await appendJobEvent(context.database,jobId,'node_completed',{nodeId:node.nodeId,reportId:scored.reportId})
        }catch(error){
          const failedPayload=failure(error)
          failures.push({nodeId:node.nodeId,error:failedPayload.error})
          await appendJobEvent(context.database,jobId,'node_failed',{nodeId:node.nodeId,...failedPayload})
        }
      }
      if(failures.length){
        throw new ContentError('VALIDATION_FAILED',{
          error:failures.map(entry=>entry.error).join('；'),
          failures,
        })
      }
      await finishJob(context,jobId,{nodeIds:completedIds})
      return
    }
    if(job.type==='generate_seo'){
      const flatten=(nodes:GenerationNodeRequest[]):GenerationNodeRequest[]=>nodes.flatMap(node=>[node,...flatten(node.children??[])])
      const requests=flatten(input.nodes!)
      if(new Set(requests.map(node=>node.nodeId)).size!==requests.length)throw new ContentError('VALIDATION_FAILED',{field:'nodeId'})
      await appendJobEvent(context.database,jobId,'job_started',{nodeTotal:requests.length})
      const completedIds:string[]=[]
      const failures:Array<{nodeId:string;error:string}>=[]
      const seoOutputSchema=z.object({
        seo:z.object({
          title:z.string().max(60),
          description:z.string().max(160),
          ogImage:z.object({mediaId:z.string()}).strict().nullable(),
        }).strict(),
      }).strict()
      for(const node of requests){
        await appendJobEvent(context.database,jobId,'node_started',{nodeId:node.nodeId})
        try{
          const existing=await readContent(context,node.ref,node.nodeId,input.locale)
          const content=structuredClone(existing.content)
          normalizeSpecialPageSlug(content)
          const seoTitle=String(content.locale.title??'')
          const seoBundle=await knowledgeFor(seoTitle,input.instruction??'')
          const seoPrompt=buildSeoPromptContext({
            locale:input.locale,
            pageRole:pageRoleFromContent(content),
            title:seoTitle,
            ...(input.instruction!==undefined?{instruction:input.instruction}:{}),
            company:model.settings.company,
            knowledge:seoBundle.knowledge,
            knowledgeAssets:seoBundle.knowledgeAssets,
            localeContent:content.locale,
          })
          let seoResult=seoOutputSchema.safeParse(await completeJson({system,user:JSON.stringify(seoPrompt)}))
          if(!seoResult.success){
            seoResult=seoOutputSchema.safeParse(await completeJson({system,user:JSON.stringify({
              ...seoPrompt,
              previousErrors:seoResult.error.issues,
              reminder:SEO_GENERATION_SHAPE_REMINDER,
            })}))
            if(!seoResult.success){
              throw new ContentError('VALIDATION_FAILED',{
                field:'seo',
                issues:seoResult.error.issues,
                error:'搜索引擎信息格式无效',
              })
            }
          }
          content.locale.seo=seoResult.data.seo
          await validateGeneratedContent(content,reader,model.appearance.themeId,pluginIds)
          await persistGeneratedNode(context,{
            jobId,
            siteId,
            content,
            revision:existing.revision,
          })
          completedIds.push(node.nodeId)
        }catch(error){
          const failedPayload=failure(error)
          failures.push({nodeId:node.nodeId,error:failedPayload.error})
          await appendJobEvent(context.database,jobId,'node_failed',{nodeId:node.nodeId,...failedPayload})
        }
      }
      if(failures.length){
        throw new ContentError('VALIDATION_FAILED',{
          error:failures.map(entry=>entry.error).join('；'),
          failures,
        })
      }
      await finishJob(context,jobId,{nodeIds:completedIds})
      return
    }
    const prepared:Array<{content:ManagedContent;revision:string|null}>=[]
    const flatten=(nodes:GenerationNodeRequest[]):GenerationNodeRequest[]=>nodes.flatMap(node=>[node,...flatten(node.children??[])])
    const requests=job.type==='generate_nodes' ? flatten(input.nodes!) : job.type==='generate_node' ? [input.node!] : []
    if(new Set(requests.map(node=>node.nodeId)).size!==requests.length)throw new ContentError('VALIDATION_FAILED',{field:'nodeId'})
    const pending:PendingTarget[]=[]
    for(const node of requests){
      const created=newContent(node,input.locale)
      try{
        const existing=await readContent(context,node.ref,node.nodeId,input.locale)
        const content={
          ...created,
          meta:{...existing.content.meta,updatedAt:created.meta.updatedAt},
          ...(existing.content.collectionId
            ?{collectionId:existing.content.collectionId}
            :created.collectionId
              ?{collectionId:created.collectionId}
              :{}),
        }
        normalizeSpecialPageSlug(content)
        pending.push({content,revision:existing.revision,node})
      }catch(error){
        if(!(error instanceof ContentError&&error.code==='NOT_FOUND'))throw error
        // generate_nodes 要求目标已在磁盘（通常来自 save-structure）；禁止本 Job 内无空壳新建
        if(job.type==='generate_nodes')throw new ContentError('NOT_FOUND',{nodeId:node.nodeId,ref:node.ref})
        normalizeSpecialPageSlug(created)
        pending.push({content:created,revision:null,node})
      }
    }
    for(const target of snapshot.targets){
      pending.push(target)
    }
    if(!pending.length&&job.type==='translate_site'){
      await appendJobEvent(context.database,jobId,'job_started',{nodeTotal:0})
      const emptyStringsResult=await ensureFixedStringsTranslated({
        context,
        defaultLocale:model.settings.defaultLocale,
        targetLocale:input.targetLocale!,
        instruction:input.instruction,
        system,
        promptExtra:{...promptBase,knowledge:snapshot.knowledge,knowledgeAssets:snapshot.knowledgeAssets},
      })
      await appendJobEvent(context.database,jobId,'fixed_strings_checked',{result:emptyStringsResult})
      await finishJob(context,jobId,{nodeIds:[]})
      return
    }
    if(!pending.length)throw new ContentError('VALIDATION_FAILED',{field:'target'})
    await appendJobEvent(context.database,jobId,'job_started',{nodeTotal:pending.length})
    if(job.type==='translate_node'||job.type==='translate_site'){
      const stringsResult=await ensureFixedStringsTranslated({
        context,
        defaultLocale:model.settings.defaultLocale,
        targetLocale:input.targetLocale!,
        instruction:input.instruction,
        system,
        promptExtra:{...promptBase,knowledge:snapshot.knowledge,knowledgeAssets:snapshot.knowledgeAssets},
      })
      await appendJobEvent(context.database,jobId,'fixed_strings_checked',{result:stringsResult})
    }
    let failed=false
    for(const target of pending){
      const id=nodeId(target.content)
      await appendJobEvent(context.database,jobId,'node_started',{nodeId:id})
      try{
        const content=structuredClone(target.content)
        normalizeSpecialPageSlug(content)
        if(target.revision===null){
          if(!target.node)throw new ContentError('VALIDATION_FAILED',{field:'node'})
          const shellKnowledge=await knowledgeFor(target.node.title,target.node.requirements)
          const localeShellSchema=z.object({locale:z.record(z.string(),z.unknown())}).strict()
          const localePrompt=buildLocaleShellPromptContext({
            locale:input.locale,
            pageRole:pageRoleFromContent(content),
            node:{
              nodeId:target.node.nodeId,
              ref:target.node.ref,
              title:target.node.title,
              requirements:target.node.requirements,
              ...(target.node.collectionId?{collectionId:target.node.collectionId}:{}),
            },
            knowledge:shellKnowledge.knowledge,
            shellLocale:content.locale,
          })
          let localeResult=localeShellSchema.safeParse(normalizeLocaleShellOutput(await completeJson({system,user:JSON.stringify(localePrompt)})))
          if(!localeResult.success){
            localeResult=localeShellSchema.safeParse(normalizeLocaleShellOutput(await completeJson({system,user:JSON.stringify({
              ...localePrompt,
              previousErrors:localeResult.error.issues,
              reminder:LOCALE_SHELL_GENERATION_SHAPE_REMINDER,
            })})))
            if(!localeResult.success){
              throw new ContentError('VALIDATION_FAILED',{
                field:'locale',
                issues:localeResult.error.issues,
                error:'新建内容语言文件格式无效',
              })
            }
          }
          content.locale=localeResult.data.locale
          ensureLocaleSchemaVersion(content.locale,input.locale)
          content.locale.blocks=[]
          normalizeSpecialPageSlug(content)
        }
        if(job.type==='rewrite_block'){
          const find=(blocks:BlockNode[]):BlockNode|undefined=>{for(const block of blocks){if(block.id===input.blockId)return block;const nested=find(block.children);if(nested)return nested}return undefined}
          const block=find(content.locale.blocks as BlockNode[])
          if(!block)throw new ContentError('NOT_FOUND',{blockId:input.blockId})
          const registered=registry.get(block.type)
          if(!registered)throw new ContentError('VALIDATION_FAILED',{blockType:block.type})
          const fields=registered.fields as BlockPromptField[]
          const pageTitle=String(content.locale.title??'')
          const rewriteBundle=await knowledgeFor(pageTitle,input.instruction??'')
          const rewritePrompt=buildBlockPromptContext({
            locale:input.locale,
            pageRole:pageRoleFromContent(content),
            title:pageTitle,
            knowledge:rewriteBundle.knowledge,
            knowledgeAssets:rewriteBundle.knowledgeAssets,
            linkTargets,
            block:{id:block.id,type:block.type,requirements:input.instruction??''},
            fields,
            fieldShapes:shapeExamplesForFields(fields),
            mediaGuidance:mediaGuidanceForPrompt(rewriteBundle.knowledgeAssets.length),
            existingProps:block.props,
          })
          const output=await completeJson({system,user:JSON.stringify(rewritePrompt)})
          const rewritten=z.object({props:z.record(z.string(),z.unknown()),children:z.array(z.unknown())}).strict().parse(output)
          block.props=finalizeGeneratedBlockProps(rewritten.props,fields,linkIndex)
          assertGenerationMediaRefs(block.props,fields,new Set(rewriteBundle.knowledgeAssets.map(asset=>asset.assetId)))
        }else if(job.type==='translate_node'||job.type==='translate_site'){
          const localeShellSchema=z.object({locale:z.record(z.string(),z.unknown())}).strict()
          const translatePrompt=buildTranslatePromptContext({
            targetLocale:input.targetLocale!,
            pageRole:pageRoleFromContent(content),
            sourceLocale:content.locale,
            knowledge:snapshot.knowledge,
            knowledgeAssets:snapshot.knowledgeAssets,
          })
          let translateResult=localeShellSchema.safeParse(normalizeLocaleShellOutput(await completeJson({system,user:JSON.stringify(translatePrompt)})))
          if(!translateResult.success){
            translateResult=localeShellSchema.safeParse(normalizeLocaleShellOutput(await completeJson({system,user:JSON.stringify({
              ...translatePrompt,
              previousErrors:translateResult.error.issues,
              reminder:TRANSLATE_LOCALE_SHAPE_REMINDER,
            })})))
            if(!translateResult.success){
              throw new ContentError('VALIDATION_FAILED',{
                field:'locale',
                issues:translateResult.error.issues,
                error:'翻译结果语言文件格式无效',
              })
            }
          }
          const translated=translateResult.data.locale
          ensureLocaleSchemaVersion(translated,input.targetLocale!)
          const identity=(blocks:BlockNode[]):unknown=>blocks.map(block=>({id:block.id,type:block.type,children:identity(block.children)}))
          if(canonical(identity(content.locale.blocks as BlockNode[]))!==canonical(identity(translated.blocks as BlockNode[]))){
            throw new ContentError('VALIDATION_FAILED',{field:'blocks',error:'翻译结果改变了区块 id/type/children 结构'})
          }
          const localized=applyTranslatedLocale({
            sourceLocale:content.locale,
            translatedLocale:translated,
            targetLocale:input.targetLocale!,
            registry,
          })
          ensureLocaleSchemaVersion(localized)
          localized.sourceHash=input.targetLocale===model.settings.defaultLocale?null:sourceHashFor(content.locale)
          content.locale=localized
          normalizeSpecialPageSlug(content)
        }else{
          const nodeTitle=target.node?.title??String(content.locale.title??'')
          const nodeRequirements=target.node?.requirements??input.instruction??''
          const nodeBundle=await knowledgeFor(nodeTitle,nodeRequirements)
          const nodeKnowledge=nodeBundle.knowledge
          const nodeAssets=nodeBundle.knowledgeAssets
          const allowedAssetIds=new Set(nodeAssets.map(asset=>asset.assetId))
          const mediaGuidance=mediaGuidanceForPrompt(nodeAssets.length)
          const pageRole=pageRoleFromContent(content)
          const outlineSchema=z.object({blocks:z.array(z.object({id:z.string(),type:z.string(),requirements:z.string()}).strict())}).strict()
          const outlinePrompt=buildOutlinePromptContext({
            locale:input.locale,
            pageRole,
            title:nodeTitle,
            requirements:nodeRequirements,
            knowledge:nodeKnowledge,
            knowledgeAssets:nodeAssets,
            mediaGuidance,
            blocks:outlineCatalogue,
          })
          let outline=outlineSchema.safeParse(await completeJson({system,user:JSON.stringify(outlinePrompt),model:appConfig.aiOutlineModel}))
          if(!outline.success){
            outline=outlineSchema.safeParse(await completeJson({system,user:JSON.stringify({...outlinePrompt,previousErrors:outline.error.issues,reminder:'上一次输出不是大纲格式，请只返回 {blocks:[{id,type,requirements}]}'}),model:appConfig.aiOutlineModel}))
            if(!outline.success)throw new ContentError('VALIDATION_FAILED',{field:'outline',issues:outline.error.issues})
          }
          const outlineBlocks=filterOutlineBlocksForAvailableMedia(
            outline.data.blocks,
            catalogue.map(block=>({type:block.type,fields:block.fields})),
            nodeAssets.length,
          )
          await appendJobEvent(context.database,jobId,'outline_completed',{nodeId:id,outline:outlineBlocks})
          const blocks:BlockNode[]=[]
          const blockPropsSchema=z.object({props:z.record(z.string(),z.unknown()),children:z.array(z.unknown())}).strict()
          for(const definition of outlineBlocks){
            const registered=registry.get(definition.type)
            if(!registered)throw new ContentError('VALIDATION_FAILED',{blockType:definition.type})
            const fields=registered.fields as BlockPromptField[]
            const fieldShapes=shapeExamplesForFields(fields)
            const blockPrompt=buildBlockPromptContext({
              locale:input.locale,
              pageRole,
              title:nodeTitle,
              knowledge:nodeKnowledge,
              knowledgeAssets:nodeAssets,
              linkTargets,
              block:{id:definition.id,type:definition.type,requirements:definition.requirements},
              fields,
              fieldShapes,
              mediaGuidance,
            })
            let attempt=0
            let previousValidation:Record<string,unknown>|undefined
            let completedBlock:BlockNode|undefined
            while(true){
              const userPayload=previousValidation
                ?{...blockPrompt,previousErrors:previousValidation,previousIssues:previousValidation,fieldShapes,mediaGuidance}
                :blockPrompt
              let blockResult=blockPropsSchema.safeParse(await completeJson({system,user:JSON.stringify(userPayload)}))
              if(!blockResult.success){
                blockResult=blockPropsSchema.safeParse(await completeJson({system,user:JSON.stringify({...blockPrompt,previousErrors:blockResult.error.issues,fieldShapes,mediaGuidance,reminder:BLOCK_GENERATION_SHAPE_REMINDER})}))
                if(!blockResult.success)throw new ContentError('VALIDATION_FAILED',{field:'block',blockId:definition.id,issues:blockResult.error.issues})
              }
              const props=finalizeGeneratedBlockProps(blockResult.data.props,fields,linkIndex)
              const block:BlockNode={id:definition.id,type:definition.type,props,children:blockResult.data.children as BlockNode[]}
              const candidate={...content,locale:{...content.locale,blocks:[block]}}
              normalizeSpecialPageSlug(candidate)
              try{
                assertGenerationMediaRefs(props,fields,allowedAssetIds)
                await validateGeneratedContent(
                  contentCloneForMediaSchemaValidation(candidate),
                  reader,
                  model.appearance.themeId,
                  pluginIds,
                )
                completedBlock=block
                break
              }catch(error){
                if(!shouldRetryBlockValidation(attempt))throw error
                previousValidation=error instanceof ContentError?error.details:{error:error instanceof Error?error.message:String(error)}
                attempt+=1
              }
            }
            blocks.push(completedBlock!)
            await appendJobEvent(context.database,jobId,'block_completed',{nodeId:id,blockId:completedBlock!.id,blockType:completedBlock!.type,props:completedBlock!.props})
          }
          content.locale.blocks=blocks
        }
        normalizeSpecialPageSlug(content)
        const siteId=String(job.site_id)
        const promoted=await promoteKnowledgeAssets(context,siteId,content)
        await validateGeneratedContent(promoted,reader,model.appearance.themeId,pluginIds)
        if(job.type==='generate_nodes'||job.type==='translate_site'){
          await persistGeneratedNode(context,{
            jobId,
            siteId,
            content:promoted,
            revision:target.revision,
          })
        }else{
          prepared.push({content:promoted,revision:target.revision})
        }
      }catch(error){
        if(job.type!=='generate_nodes'&&job.type!=='translate_site')throw error
        failed=true
        await appendJobEvent(context.database,jobId,'node_failed',{nodeId:id,...failure(error)})
      }
    }
    if(prepared.length){
      const siteId=String(job.site_id)
      for(let index=0;index<prepared.length;index++){
        const change=prepared[index]
        prepared[index]={...change,content:await promoteKnowledgeAssets(context,siteId,change.content)}
      }
      await saveContentBatch(context,prepared)
      for(const target of prepared)await appendJobEvent(context.database,jobId,'node_completed',{nodeId:nodeId(target.content)})
    }
    if(failed)throw new ContentError('VALIDATION_FAILED',{error:'存在生成失败的节点'})
    await finishJob(context,jobId,{nodeIds:pending.map(target=>nodeId(target.content))})
  }catch(error){
    const result=failure(error)
    await context.database.query("UPDATE jobs SET status='failed',error=$2,result=$3,updated_at=NOW() WHERE job_id=$1",[jobId,result.error,result])
    await appendJobEvent(context.database,jobId,'job_failed',result)
  }
}

function failure(error:unknown):{code:string;error:string;details:Record<string,unknown>}{
  const details=error instanceof ContentError?error.details:{}
  const fromDetails=typeof details.error==='string'&&details.error.trim()?details.error.trim():null
  return {
    code:error instanceof ContentError?error.code:'VALIDATION_FAILED',
    error:fromDetails??(error instanceof Error?error.message:String(error)),
    details,
  }
}
async function finishJob(context:ContentContext,jobId:string,result:Record<string,unknown>):Promise<void>{
  await context.database.query("UPDATE jobs SET status='completed',result=$2,updated_at=NOW() WHERE job_id=$1",[jobId,result])
  await appendJobEvent(context.database,jobId,'job_completed',result)
}
