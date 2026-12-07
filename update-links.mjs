const SOURCE_URL =
  'https://www.supercheats.com/monopoly-go-walkthrough-guide/free-monopoly-go-dice-links/'

const {
  CF_ACCOUNT_ID,
  CF_KV_NAMESPACE_ID,
  CF_API_TOKEN,
} = process.env

if (!CF_ACCOUNT_ID || !CF_KV_NAMESPACE_ID || !CF_API_TOKEN) {
  console.error('Missing required Cloudflare environment variables.')
  process.exit(1)
}

async function main() {
  const res = await fetch(SOURCE_URL, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(10000),
  })

  if (!res.ok) {
    throw new Error(`Failed to fetch source page: HTTP ${res.status}`)
  }

  const htmlText = await res.text()
  const links = extractLinks(htmlText)

  const now = new Date()
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)

  const recentLinks = links.filter(
    (l) => l.parsedDate >= sevenDaysAgo && l.parsedDate <= now
  )

  const seen = new Set()
  const uniqueLinks = []
  for (const l of recentLinks) {
    if (!seen.has(l.href)) {
      seen.add(l.href)
      uniqueLinks.push(l)
    }
  }

  uniqueLinks.sort((a, b) => b.parsedDate - a.parsedDate)

  const tableHtml =
    uniqueLinks.length === 0
      ? '<p>No Monopoly GO dice links found in the last 7 days.</p>'
      : buildTableHtml(uniqueLinks)

  await writeToKv('monopoly_links_html', tableHtml)
  console.log(`Updated KV with ${uniqueLinks.length} recent link(s).`)
}

function buildTableHtml(items) {
  const rows = items
    .map(
      (l) => `
      <tr>
        <td>${escapeHtml(l.dateText)} ${l.parsedDate.getUTCFullYear()}</td>
        <td>${escapeHtml(l.reward)}</td>
        <td><a href="${escapeHtml(l.href)}" target="_blank" rel="noopener noreferrer">Open</a></td>
      </tr>`
    )
    .join('')

  return `
    <table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;width:100%;max-width:600px;text-align:left;">
      <thead>
        <tr style="background:#f2f2f2;">
          <th>Date</th>
          <th>Reward</th>
          <th>Link</th>
        </tr>
      </thead>
      <tbody>${rows}
      </tbody>
    </table>
  `.trim()
}

async function writeToKv(key, value) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/storage/kv/namespaces/${CF_KV_NAMESPACE_ID}/values/${encodeURIComponent(key)}`

  const kvRes = await fetch(url, {
    method: 'PUT',
    headers: {
      'Authorization': `Bearer ${CF_API_TOKEN}`,
      'Content-Type': 'text/plain; charset=utf-8',
    },
    body: value,
  })

  if (!kvRes.ok) {
    const errText = await kvRes.text()
    throw new Error(`KV write failed (${kvRes.status}): ${errText}`)
  }
}

function extractLinks(htmlText) {
  const linkRegex =
    /<a[^>]+href=["'](https:\/\/mply\.io\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  const results = []
  let match

  while ((match = linkRegex.exec(htmlText)) !== null) {
    const href = decodeHtmlEntities(match[1].trim())
    const cleanText = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim()

    const parts = cleanText.split(/\s+[-–—]\s+/)
    if (parts.length >= 2) {
      const reward = parts[0].trim()
      const dateText = parts.slice(1).join(' - ').trim()
      const parsedDate = parseDateFromText(dateText)
      if (parsedDate) {
        results.push({ href, reward, dateText, parsedDate })
      }
    }
  }

  return results
}

function parseDateFromText(text) {
  try {
    const cleaned = text.replace(/\b(\d+)(st|nd|rd|th)\b/i, '$1').trim()
    const now = new Date()
    let year = now.getUTCFullYear()

    let parsed = new Date(`${cleaned} ${year} UTC`)
    if (Number.isNaN(parsed.getTime())) return null

    if (now.getUTCMonth() === 0 && parsed.getUTCMonth() === 11) {
      year -= 1
      parsed = new Date(`${cleaned} ${year} UTC`)
    }

    return Number.isNaN(parsed.getTime()) ? null : parsed
  } catch {
    return null
  }
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&ndash;|&#8211;/g, '–')
    .replace(/&mdash;|&#8212;/g, '—')
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
