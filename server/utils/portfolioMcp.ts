import { createClient, type SupabaseClient } from '@supabase/supabase-js'

interface UpsertProjectInput {
  slug?: string
  name?: string
  description?: string
  body?: string
  highlights?: string[]
  stack?: string[]
  repo?: string
  demo?: string
  image_url?: string | null
  images?: string[]
}

let adminClient: Promise<SupabaseClient> | null = null

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function asStringArray(value: unknown, label: string): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error(`${label} must be an array of strings`)
  }
  return value.map((item) => item.trim()).filter(Boolean)
}

function asHttpUrl(value: string, label: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${label} must be an http(s) URL`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${label} must be an http(s) URL`)
  }
  return url.toString()
}

async function createAdminClient(): Promise<SupabaseClient> {
  const config = useRuntimeConfig()
  const url = config.public.supabaseUrl
  if (!url) throw new Error('NUXT_PUBLIC_SUPABASE_URL is not set')

  if (config.supabaseServiceRoleKey) {
    return createClient(url, config.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  }

  if (!config.public.supabasePublishableKey) {
    throw new Error('NUXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set')
  }
  if (!config.mcpEmail || !config.mcpPassword) {
    throw new Error(
      'Set NUXT_MCP_EMAIL and NUXT_MCP_PASSWORD in .env (gitignored) to the admin login, or set NUXT_SUPABASE_SERVICE_ROLE_KEY.',
    )
  }

  const client = createClient(url, config.public.supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error } = await client.auth.signInWithPassword({
    email: config.mcpEmail,
    password: config.mcpPassword,
  })
  if (error) throw new Error(error.message)
  return client
}

function getAdminClient(): Promise<SupabaseClient> {
  if (!adminClient) {
    adminClient = createAdminClient().catch((error: unknown) => {
      adminClient = null
      throw error
    })
  }
  return adminClient
}

async function profileId(supabase: SupabaseClient): Promise<string> {
  const { data, error } = await supabase.from('profiles').select('id').limit(1).single()
  if (error) throw new Error(error.message)
  if (!data) throw new Error('No portfolio profile found')
  return data.id
}

export const mcpTools = [
  {
    name: 'list_projects',
    description: 'List portfolio projects already stored in this local site.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_project',
    description: 'Get one portfolio project by slug, including gallery image URLs.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' } },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'upsert_project',
    description:
      'Insert a project into this portfolio, or update it when the slug already exists. Use this to publish the project you are working on. Gallery image URLs are appended.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Project title. Required when creating.' },
        slug: { type: 'string', description: 'URL slug. Derived from name when omitted.' },
        description: { type: 'string' },
        body: { type: 'string', description: 'Markdown write-up shown on the project page.' },
        highlights: { type: 'array', items: { type: 'string' } },
        stack: { type: 'array', items: { type: 'string' } },
        repo: { type: 'string' },
        demo: { type: 'string' },
        image_url: { type: 'string', description: 'Cover image URL. Pass an empty string to clear it.' },
        images: { type: 'array', items: { type: 'string' }, description: 'Extra gallery image URLs to append.' },
      },
      additionalProperties: false,
    },
  },
] as const

export async function callMcpTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  if (name === 'list_projects') return listProjects()
  if (name === 'get_project') {
    if (typeof args.slug !== 'string' || !args.slug.trim()) throw new Error('slug is required')
    return getProject(args.slug)
  }
  if (name === 'upsert_project') return upsertProject(args)
  throw new Error(`Unknown tool: ${name}`)
}

async function listProjects() {
  const supabase = await getAdminClient()
  const { data, error } = await supabase
    .from('projects')
    .select('id, slug, name, description, stack, repo, demo, image_url')
    .order('sort_order', { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? []).map((project) => ({
    ...project,
    url: `/projects/${project.slug}`,
  }))
}

async function getProject(slug: string) {
  const supabase = await getAdminClient()
  const { data, error } = await supabase.from('projects').select('*').eq('slug', slugify(slug)).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new Error(`No project with slug "${slugify(slug)}"`)

  const { data: images, error: imagesError } = await supabase
    .from('images')
    .select('url, sort_order')
    .eq('from_table', 'projects')
    .eq('from_id', data.id)
    .order('sort_order', { ascending: true })
  if (imagesError) throw new Error(imagesError.message)

  return { ...data, images: images ?? [], url: `/projects/${data.slug}` }
}

async function upsertProject(raw: Record<string, unknown>) {
  const name = typeof raw.name === 'string' ? raw.name.trim() : undefined
  const requestedSlug = typeof raw.slug === 'string' ? raw.slug.trim() : ''
  const slug = slugify(requestedSlug || name || '')
  if (!slug) throw new Error('slug or name is required')

  const input: UpsertProjectInput = { slug }
  if (name) input.name = name
  if (typeof raw.description === 'string') input.description = raw.description
  if (typeof raw.body === 'string') input.body = raw.body
  if (typeof raw.repo === 'string') input.repo = raw.repo
  if (typeof raw.demo === 'string') input.demo = raw.demo
  if (raw.image_url === null || raw.image_url === '') input.image_url = null
  else if (typeof raw.image_url === 'string') input.image_url = asHttpUrl(raw.image_url, 'image_url')
  input.highlights = asStringArray(raw.highlights, 'highlights')
  input.stack = asStringArray(raw.stack, 'stack')
  input.images = asStringArray(raw.images, 'images')?.map((url) => asHttpUrl(url, 'images'))

  const supabase = await getAdminClient()
  const { data: existing, error: existingError } = await supabase
    .from('projects')
    .select('id')
    .eq('slug', slug)
    .maybeSingle()
  if (existingError) throw new Error(existingError.message)

  const fields = {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.body !== undefined ? { body: input.body } : {}),
    ...(input.highlights !== undefined ? { highlights: input.highlights } : {}),
    ...(input.stack !== undefined ? { stack: input.stack } : {}),
    ...(input.repo !== undefined ? { repo: input.repo } : {}),
    ...(input.demo !== undefined ? { demo: input.demo } : {}),
    ...(input.image_url !== undefined ? { image_url: input.image_url } : {}),
  }

  let id = existing?.id as string | undefined
  let created = false

  if (!id) {
    if (!input.name) throw new Error('name is required to create a project')
    const ownerId = await profileId(supabase)
    const { data: maxRow } = await supabase
      .from('projects')
      .select('sort_order')
      .eq('profile_id', ownerId)
      .order('sort_order', { ascending: false })
      .limit(1)
      .maybeSingle()

    const { data, error } = await supabase
      .from('projects')
      .insert({
        profile_id: ownerId,
        slug,
        name: input.name,
        description: input.description ?? '',
        body: input.body ?? '',
        highlights: input.highlights ?? [],
        stack: input.stack ?? [],
        repo: input.repo ?? '',
        demo: input.demo ?? '#',
        image_url: input.image_url ?? null,
        sort_order: (maxRow?.sort_order ?? -1) + 1,
      })
      .select('id')
      .single()
    if (error) throw new Error(error.message)
    id = data.id
    created = true
  } else if (Object.keys(fields).length) {
    const { error } = await supabase.from('projects').update(fields).eq('id', id)
    if (error) throw new Error(error.message)
  }

  if (input.images?.length) {
    const { data: maxImage } = await supabase
      .from('images')
      .select('sort_order')
      .eq('from_table', 'projects')
      .eq('from_id', id)
      .order('sort_order', { ascending: false })
      .limit(1)
      .maybeSingle()

    let sortOrder = (maxImage?.sort_order ?? -1) + 1
    const rows = input.images.map((url) => ({
      from_table: 'projects',
      from_id: id,
      url,
      sort_order: sortOrder++,
    }))
    const { error } = await supabase.from('images').insert(rows)
    if (error) throw new Error(error.message)
  }

  return {
    created,
    ...(await getProject(slug)),
  }
}
