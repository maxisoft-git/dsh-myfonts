/**
 * dsh-myfonts — Client half (browser).
 *
 * One right-sidebar tab: drop an image with a line of text, get the text
 * regions the WhatTheFont service found and the MyFonts families ranked by
 * confidence, with specimen renders and links to the font pages. Everything is
 * shown from the JSON the Host tool returned, so the tab and the chat never
 * disagree, and the last run of the workspace comes back on its own.
 *
 * UI text follows the browser language (English, Russian, Chinese); the
 * specimen images come through the Host route, so no external origin is needed.
 * Styling uses host theme tokens with literal fallbacks only: a renamed token
 * degrades the look, it never breaks the tab.
 */
window.__ModuleLoader__.load({
  id: 'dsh-myfonts',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const TAB_ID = 'dsh-myfonts'
    const KIND = 'myfonts'
    const API_IDENTIFY = '/api/myfonts/identify'
    const API_LAST = '/api/myfonts/last'
    const API_SPECIMEN = '/api/myfonts/specimen'

    const TEXT = {
      en: {
        title: 'Fonts',
        subtitle: 'WhatTheFont · Monotype',
        dropTitle: 'Drop an image here',
        dropHint: 'Or click to pick a file, or paste (⌘V). One line of text works best: a logo, a sign, a crop from a layout.',
        busyTitle: 'Identifying…',
        busyHint: 'Looking for text and comparing it with the MyFonts catalogue.',
        regions: 'Regions:',
        regionDisabled: 'Drop the image again to switch regions',
        regionTitle: index => `Identify region #${index}`,
        another: 'Another image',
        hide: 'Hide',
        regionsOption: 'regions',
        fontsOption: 'fonts',
        confidenceOption: 'confidence',
        confAny: 'any',
        noText: 'No text found in the image. The crop needs a readable line: one line, contrasting background.',
        noMatches: 'The service found no font from the MyFonts catalogue. This happens with free and custom fonts — try another image or region.',
        note: 'Percentages are the service confidence over the image regions, not proof of a match. The font may be free or custom and missing from the MyFonts catalogue.',
        page: 'Font page ↗',
        buy: 'Buy ↗',
        from: 'from',
        styles: 'styles',
        free: 'free styles',
        specimenAlt: family => `${family} specimen`,
        errorType: 'Pick an image file: PNG, JPEG, GIF, WebP or BMP.',
        errorNoImage: 'The image is no longer in memory: drop the file again to switch regions.',
        guideTitle: 'Fonts',
        guideDescription: 'Identify a font from an image: drop a file, get MyFonts families with specimens',
        panelLabel: 'Fonts',
        panelDescription: 'Open the «Fonts» tab in the right sidebar',
      },
      ru: {
        title: 'Шрифты',
        subtitle: 'WhatTheFont · Monotype',
        dropTitle: 'Перетащи картинку сюда',
        dropHint: 'Или нажми, чтобы выбрать файл, или вставь из буфера (⌘V). Лучше всего работает одна строка текста: логотип, вывеска, кадр из макета.',
        busyTitle: 'Распознаю…',
        busyHint: 'Ищу текст на изображении и сравниваю с каталогом MyFonts.',
        regions: 'Области:',
        regionDisabled: 'Перетащи картинку заново, чтобы переключить область',
        regionTitle: index => `Распознать область #${index}`,
        another: 'Другая картинка',
        hide: 'Скрыть',
        regionsOption: 'областей',
        fontsOption: 'шрифтов',
        confidenceOption: 'уверенность',
        confAny: 'любая',
        noText: 'Текст на изображении не найден. Нужен кадр с читаемой надписью — одна строка, контрастный фон.',
        noMatches: 'Сервис не нашёл шрифт из каталога MyFonts. Так бывает со свободными и кастомными шрифтами — попробуй другую картинку или область.',
        note: 'Проценты — уверенность сервиса по областям изображения, не гарантия совпадения. Шрифт может быть свободным или кастомным и отсутствовать в каталоге MyFonts.',
        page: 'Страница шрифта ↗',
        buy: 'Купить ↗',
        from: 'от',
        styles: 'начерт.',
        free: 'есть бесплатные',
        specimenAlt: family => `${family} — образец`,
        errorType: 'Нужен файл изображения: PNG, JPEG, GIF, WebP или BMP.',
        errorNoImage: 'Картинки нет в памяти: перетащи файл заново, чтобы переключить область.',
        guideTitle: 'Шрифты',
        guideDescription: 'Распознать шрифт по картинке: перетащи файл, получи семейства MyFonts с образцами',
        panelLabel: 'Шрифты',
        panelDescription: 'Открыть вкладку «Шрифты» в правом сайдбаре',
      },
      zh: {
        title: '字体',
        subtitle: 'WhatTheFont · Monotype',
        dropTitle: '把图片拖到这里',
        dropHint: '点击选择文件，或直接粘贴（⌘V）。一行文字效果最好：logo、招牌、设计稿裁切。',
        busyTitle: '识别中…',
        busyHint: '正在定位文字并与 MyFonts 字库比对。',
        regions: '文字区域：',
        regionDisabled: '重新拖入图片才能切换区域',
        regionTitle: index => `识别区域 #${index}`,
        another: '换一张图片',
        hide: '收起',
        regionsOption: '区域',
        fontsOption: '字体数',
        confidenceOption: '置信度',
        confAny: '不限',
        noText: '图片中没有找到文字。需要一行清晰可读的文字，背景有对比。',
        noMatches: '没有在 MyFonts 字库中找到匹配字体。免费字体或定制字体常常如此，换一张图片或换一个区域再试。',
        note: '百分比是服务对这些文字区域的置信度，不代表一定匹配。字体可能是免费或定制的，并不在 MyFonts 字库中。',
        page: '字体页面 ↗',
        buy: '购买 ↗',
        from: '起价',
        styles: '款',
        free: '有免费款',
        specimenAlt: family => `${family} 字样`,
        errorType: '请选择图片文件：PNG、JPEG、GIF、WebP 或 BMP。',
        errorNoImage: '图片已不在内存中：重新拖入文件才能切换区域。',
        guideTitle: '字体',
        guideDescription: '根据图片识别字体：拖入文件，获得带字样的 MyFonts 字体家族',
        panelLabel: '字体',
        panelDescription: '在右侧栏打开「字体」标签页',
      },
    }

    /** The UI language from the browser, English by default. */
    function pickText() {
      const tags = Array.isArray(navigator?.languages) && navigator.languages.length > 0
        ? navigator.languages
        : [navigator?.language ?? 'en']
      for (const tag of tags) {
        const normalized = String(tag).toLowerCase()
        if (normalized.startsWith('ru')) return TEXT.ru
        if (normalized.startsWith('zh')) return TEXT.zh
        if (normalized.startsWith('en')) return TEXT.en
      }
      return TEXT.en
    }

    const L = pickText()

    const S = {
      root: {
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: '10px 10px 18px',
        height: '100%',
        boxSizing: 'border-box',
        overflow: 'auto',
        fontSize: 12.5,
        lineHeight: 1.4,
        color: 'var(--dsw-alias-text-primary, #17181a)',
      },
      head: { display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' },
      title: { fontSize: 13.5, fontWeight: 650, margin: 0 },
      meta: { fontSize: 10.5, color: 'var(--dsw-alias-text-tertiary, #8a8f98)' },
      drop: busy => ({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        padding: '16px 12px',
        border: '1.5px dashed var(--dsw-alias-border, #d9dce1)',
        borderRadius: 10,
        background: 'var(--dsw-alias-bg-elevated, #f7f8fa)',
        cursor: busy ? 'progress' : 'pointer',
        textAlign: 'center',
        opacity: busy ? 0.7 : 1,
        transition: 'border-color 120ms ease, background 120ms ease',
      }),
      dropOver: {
        borderColor: 'var(--dsw-alias-accent, #0b69ff)',
        background: 'var(--dsw-alias-bg-hover, #eef4ff)',
      },
      dropTitle: { fontSize: 12, fontWeight: 600 },
      dropHint: { fontSize: 10.5, color: 'var(--dsw-alias-text-secondary, #5b6068)', maxWidth: 300 },
      row: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
      select: {
        fontSize: 11,
        padding: '2px 5px',
        borderRadius: 6,
        border: '1px solid var(--dsw-alias-border, #d9dce1)',
        background: 'var(--dsw-alias-bg-elevated, #fff)',
        color: 'inherit',
      },
      label: { fontSize: 10.5, color: 'var(--dsw-alias-text-tertiary, #8a8f98)' },
      thumb: {
        width: 76,
        height: 26,
        objectFit: 'contain',
        borderRadius: 6,
        border: '1px solid var(--dsw-alias-border, #d9dce1)',
        background: 'var(--dsw-alias-bg-elevated, #fff)',
        flex: '0 0 auto',
      },
      fileName: { fontSize: 11.5, fontWeight: 600 },
      chip: active => ({
        fontSize: 10.5,
        padding: '2px 7px',
        borderRadius: 999,
        border: `1px solid ${active ? 'var(--dsw-alias-accent, #0b69ff)' : 'var(--dsw-alias-border, #d9dce1)'}`,
        background: active ? 'var(--dsw-alias-bg-hover, #eef4ff)' : 'transparent',
        color: active ? 'var(--dsw-alias-accent, #0b69ff)' : 'inherit',
        cursor: 'pointer',
      }),
      card: {
        display: 'flex',
        alignItems: 'flex-start',
        gap: 8,
        padding: 8,
        border: '1px solid var(--dsw-alias-border, #e4e7eb)',
        borderRadius: 8,
        background: 'var(--dsw-alias-bg-elevated, #fff)',
      },
      cardTop: { display: 'flex', alignItems: 'center', gap: 8 },
      cardBody: { display: 'flex', flexDirection: 'column', gap: 3, flex: '1 1 auto', minWidth: 0 },
      // MyFonts serves family tiles at 2:1; the thumb keeps that ratio so the
      // tile is neither letterboxed nor cropped.
      specimen: {
        display: 'block',
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        background: '#fff',
      },
      specimenBox: {
        flex: '0 0 auto',
        width: 112,
        height: 56,
        borderRadius: 6,
        border: '1px solid var(--dsw-alias-border, #eceff3)',
        overflow: 'hidden',
        background: '#fff',
      },
      name: { fontSize: 12.5, fontWeight: 640 },
      style: { fontSize: 10.5, color: 'var(--dsw-alias-text-secondary, #5b6068)' },
      badge: percent => ({
        marginLeft: 'auto',
        flex: '0 0 auto',
        fontSize: 11,
        fontWeight: 700,
        fontVariantNumeric: 'tabular-nums',
        padding: '1px 6px',
        borderRadius: 999,
        color: percent >= 80 ? '#0a7f2e' : percent >= 50 ? '#8a5a00' : 'var(--dsw-alias-text-tertiary, #8a8f98)',
        background: percent >= 80 ? '#e7f7ec' : percent >= 50 ? '#fff5e0' : 'var(--dsw-alias-bg-elevated, #f2f3f5)',
      }),
      link: {
        fontSize: 11,
        color: 'var(--dsw-alias-accent, #0b69ff)',
        textDecoration: 'none',
      },
      footer: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
      error: {
        padding: '8px 10px',
        borderRadius: 8,
        background: '#fdecec',
        color: '#8f1d1d',
        fontSize: 11.5,
      },
      note: {
        fontSize: 10.5,
        color: 'var(--dsw-alias-text-tertiary, #8a8f98)',
        borderTop: '1px solid var(--dsw-alias-border, #eceff3)',
        paddingTop: 6,
      },
      skeleton: {
        height: 40,
        borderRadius: 10,
        border: '1px solid var(--dsw-alias-border, #e4e7eb)',
        background: 'var(--dsw-alias-bg-elevated, #f7f8fa)',
        animation: 'myfonts-pulse 1.2s ease-in-out infinite',
      },
    }

    const PULSE_CSS = '@keyframes myfonts-pulse { 0%,100% { opacity: 1 } 50% { opacity: .45 } }'

    /** Read a browser File into a `data:` URL. */
    function readAsDataUrl(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result ?? ''))
        reader.onerror = () => reject(reader.error ?? new Error('could not read the file'))
        reader.readAsDataURL(file)
      })
    }

    /** POST one identification run. */
    async function requestIdentify(body, signal) {
      const response = await fetch(API_IDENTIFY, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
        signal,
      })
      let payload = null
      try {
        payload = await response.json()
      } catch {
        // Non-JSON answer: fall through to the status check below.
      }
      if (!response.ok || payload === null || payload.ok !== true) {
        throw new Error(String(payload?.error ?? `HTTP ${response.status}`))
      }
      return payload
    }

    /** Human size for a byte count. */
    function bytes(count) {
      if (!Number.isFinite(count) || count <= 0) return ''
      if (count < 1024) return `${count} B`
      if (count < 1024 * 1024) return `${Math.round(count / 1024)} KB`
      return `${(count / 1024 / 1024).toFixed(1)} MB`
    }

    /** Milliseconds as a human duration. */
    function duration(ms) {
      if (!Number.isFinite(ms) || ms <= 0) return ''
      return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`
    }

    /** The specimen route path for one card, or nothing. */
    function specimenSrc(match, width) {
      if (typeof match?.specimenPath !== 'string' || match.specimenPath === '') return undefined
      return `${API_SPECIMEN}?p=${encodeURIComponent(match.specimenPath)}&w=${width}`
    }

    /** One font card: specimen render, family, style, confidence, links. */
    function MatchCard({ match, rank }) {
      const [broken, setBroken] = useState(false)
      const src = specimenSrc(match, 240)
      const showSpecimen = src !== undefined && !broken
      const details = [
        match.foundry,
        match.fontCount ? `${match.fontCount} ${L.styles}` : '',
        match.hasFree ? L.free : '',
      ].filter(Boolean).join(' · ')
      return h('div', { style: S.card }, [
        showSpecimen
          ? h('div', { key: 'specimen', style: S.specimenBox },
            h('img', {
              src,
              alt: L.specimenAlt(match.family),
              style: S.specimen,
              loading: 'lazy',
              onError: () => setBroken(true),
            }))
          : null,
        h('div', { key: 'body', style: S.cardBody }, [
          h('div', { key: 'top', style: S.cardTop }, [
            h('div', { key: 'names', style: { minWidth: 0 } }, [
              h('div', { key: 'rank', style: S.meta }, `${rank}.`),
              h('div', { key: 'family', style: S.name }, match.family || '—'),
              match.style !== '' && match.style !== match.family
                ? h('div', { key: 'style', style: S.style }, match.style)
                : null,
              details === '' ? null : h('div', { key: 'foundry', style: S.style }, details),
            ]),
            h('div', { key: 'percent', style: S.badge(match.percent) }, `${match.percent} %`),
          ]),
          h('div', { key: 'links', style: S.footer }, [
            match.page !== undefined
              ? h('a', { key: 'page', href: match.page, target: '_blank', rel: 'noopener noreferrer', style: S.link }, L.page)
              : null,
            match.buy !== undefined
              ? h('a', { key: 'buy', href: match.buy, target: '_blank', rel: 'noopener noreferrer', style: S.link }, L.buy)
              : null,
            match.price !== undefined
              ? h('span', { key: 'price', style: S.meta },
                `${L.from} ${match.price.currency === 'EUR' ? '€' : '$'}${String(match.price.amount).replace('.', ',')}`)
              : null,
          ]),
        ]),
      ])
    }

    /** Drop zone: click, drag and drop, or a paste of an image. */
    function DropZone({ busy, onFile }) {
      const inputRef = useRef(null)
      const [over, setOver] = useState(false)

      useEffect(() => {
        const onPaste = event => {
          const items = event.clipboardData?.items
          if (items === undefined) return
          for (const item of items) {
            if (item.kind === 'file' && item.type.startsWith('image/')) {
              const file = item.getAsFile()
              if (file !== null) {
                event.preventDefault()
                onFile(file)
                return
              }
            }
          }
        }
        window.addEventListener('paste', onPaste)
        return () => window.removeEventListener('paste', onPaste)
      }, [onFile])

      return h('div', null, [
        h('style', { key: 'css' }, PULSE_CSS),
        h('div', {
          key: 'zone',
          role: 'button',
          tabIndex: 0,
          onClick: () => { if (!busy) inputRef.current?.click() },
          onKeyDown: event => {
            if (!busy && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault()
              inputRef.current?.click()
            }
          },
          onDragOver: event => { event.preventDefault(); setOver(true) },
          onDragLeave: () => setOver(false),
          onDrop: event => {
            event.preventDefault()
            setOver(false)
            if (busy) return
            const file = event.dataTransfer?.files?.[0]
            if (file !== undefined) onFile(file)
          },
          style: { ...S.drop(busy), ...(over ? S.dropOver : {}) },
        }, [
          h('div', { key: 'title', style: S.dropTitle }, busy ? L.busyTitle : L.dropTitle),
          h('div', { key: 'hint', style: S.dropHint }, busy ? L.busyHint : L.dropHint),
          h('input', {
            key: 'input',
            ref: inputRef,
            type: 'file',
            accept: 'image/png,image/jpeg,image/gif,image/webp,image/bmp',
            style: { display: 'none' },
            onChange: event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file !== undefined) onFile(file)
            },
          }),
        ]),
      ])
    }

    /** Region chips: re-identify one text region of the same image. */
    function Regions({ regions, used, active, disabled, onPick }) {
      if (!Array.isArray(regions) || regions.length === 0) return null
      return h('div', { style: S.row }, [
        h('span', { key: 'label', style: S.label }, L.regions),
        ...regions.slice(0, 8).map(region => h('button', {
          key: String(region.index),
          type: 'button',
          disabled,
          title: disabled ? L.regionDisabled : L.regionTitle(region.index),
          onClick: () => onPick(disabled ? undefined : region.index),
          style: {
            ...S.chip(active === region.index || (active === null && used.includes(region.index))),
            cursor: disabled ? 'not-allowed' : 'pointer',
            opacity: disabled ? 0.5 : 1,
          },
        }, `#${region.index} ${region.text || '—'}`)),
      ])
    }

    /** The tab body. */
    function MyFontsTab(props) {
      const sid = props?.sid
      const [busy, setBusy] = useState(false)
      const [booting, setBooting] = useState(true)
      const [result, setResult] = useState(null)
      const [error, setError] = useState('')
      const [thumb, setThumb] = useState('')
      const [activeRegion, setActiveRegion] = useState(null)
      const [maxRegions, setMaxRegions] = useState(3)
      const [limit, setLimit] = useState(5)
      const [minPercent, setMinPercent] = useState(0)
      const [showUpload, setShowUpload] = useState(true)

      // Last uploaded image, kept in memory so a region chip can re-run without
      // a second trip through the file picker.
      const imageRef = useRef(null)
      const abortRef = useRef(null)

      useEffect(() => {
        let alive = true
        const url = sid === undefined ? API_LAST : `${API_LAST}?sid=${encodeURIComponent(sid)}`
        fetch(url, { headers: { accept: 'application/json' } })
          .then(response => response.json())
          .then(payload => {
            if (!alive || payload?.ok !== true || payload.result === null || payload.result === undefined) return
            setResult(payload.result)
            setShowUpload(false)
            const source = payload.result?.image?.source
            if (typeof source === 'string' && source !== '' && !source.startsWith('data:') && !/^https?:/.test(source)) {
              imageRef.current = { kind: 'path', value: source }
            }
          })
          .catch(() => { /* No previous run: the drop zone is the whole tab. */ })
          .finally(() => { if (alive) setBooting(false) })
        return () => {
          alive = false
          abortRef.current?.abort()
        }
      }, [sid])

      const run = useCallback(async (image, region, name) => {
        abortRef.current?.abort()
        const controller = new AbortController()
        abortRef.current = controller
        setBusy(true)
        setError('')
        try {
          const body = { image, maxRegions, limit }
          if (typeof name === 'string' && name !== '') body.name = name
          if (Number.isInteger(region)) body.region = region
          if (minPercent > 0) body.minConfidence = minPercent / 100
          if (sid !== undefined) body.sid = sid
          const payload = await requestIdentify(body, controller.signal)
          setResult(payload)
          setActiveRegion(Number.isInteger(region) ? region : null)
          setShowUpload(false)
        } catch (failure) {
          if (failure?.name !== 'AbortError') setError(String(failure?.message ?? failure))
        } finally {
          setBusy(false)
        }
      }, [limit, maxRegions, minPercent, sid])

      const onFile = useCallback(async file => {
        if (!file.type.startsWith('image/')) {
          setError(L.errorType)
          return
        }
        try {
          const dataUrl = await readAsDataUrl(file)
          setThumb(dataUrl)
          imageRef.current = { kind: 'data', value: dataUrl }
          await run(dataUrl, null, file.name)
        } catch (failure) {
          setError(String(failure?.message ?? failure))
        }
      }, [run])

      const rerun = useCallback(async region => {
        const image = imageRef.current
        if (image === null) {
          setError(L.errorNoImage)
          return
        }
        await run(image.value, region ?? null)
      }, [run])

      const matches = Array.isArray(result?.matches) ? result.matches : []
      const visible = minPercent > 0 ? matches.filter(match => match.percent >= minPercent) : matches
      const regions = Array.isArray(result?.regions) ? result.regions : []
      const used = Array.isArray(result?.used) ? result.used : []
      const languages = Array.isArray(result?.languages) ? result.languages : []
      const timings = result?.timings ?? {}
      const totalMs = Number(timings.crop ?? 0) + Number(timings.predict ?? 0) + Number(timings.search ?? 0)
      const canSwitchRegion = imageRef.current !== null && !busy

      const header = h('div', { key: 'head', style: S.head }, [
        h('h2', { key: 'title', style: S.title }, L.title),
        h('span', { key: 'meta', style: S.meta }, L.subtitle),
      ])

      if (booting) {
        return h('div', { style: S.root }, [
          h('style', { key: 'css' }, PULSE_CSS),
          header,
          h('div', { key: 's1', style: S.skeleton }),
          h('div', { key: 's2', style: S.skeleton }),
        ])
      }

      const summary = result === null ? null : h('div', { key: 'summary', style: S.row }, [
        thumb !== ''
          ? h('img', { key: 'thumb', src: thumb, alt: '', style: S.thumb })
          : null,
        h('div', { key: 'who', style: { minWidth: 0 } }, [
          h('div', { key: 'name', style: S.fileName }, result.image?.name || '—'),
          h('div', { key: 'dims', style: S.meta },
            [
              result.image?.size ? `${result.image.size.width}×${result.image.size.height}` : '',
              bytes(result.image?.bytes),
              languages.length > 0 ? `${languages.join(', ')}` : '',
              duration(totalMs),
            ].filter(Boolean).join(' · ')),
        ]),
        h('button', {
          key: 'again',
          type: 'button',
          disabled: busy,
          onClick: () => setShowUpload(value => !value),
          style: { ...S.select, marginLeft: 'auto', cursor: 'pointer' },
        }, showUpload ? L.hide : L.another),
      ])

      const body = []
      if (showUpload || result === null) {
        body.push(h(DropZone, { key: 'drop', busy, onFile }))
        body.push(h('div', { key: 'options', style: S.row }, [
          h('label', { key: 'rg', style: S.label }, `${L.regionsOption} `,
            h('select', {
              style: S.select,
              value: String(maxRegions),
              disabled: busy,
              onChange: event => setMaxRegions(Number(event.target.value)),
            }, [1, 2, 3, 5, 8].map(value => h('option', { key: value, value: String(value) }, String(value))))),
          h('label', { key: 'lim', style: S.label }, `${L.fontsOption} `,
            h('select', {
              style: S.select,
              value: String(limit),
              disabled: busy,
              onChange: event => setLimit(Number(event.target.value)),
            }, [3, 5, 10, 20].map(value => h('option', { key: value, value: String(value) }, String(value))))),
          h('label', { key: 'conf', style: S.label }, `${L.confidenceOption} `,
            h('select', {
              style: S.select,
              value: String(minPercent),
              disabled: busy,
              onChange: event => setMinPercent(Number(event.target.value)),
            }, [[0, L.confAny], [50, '≥ 50 %'], [70, '≥ 70 %']].map(([value, label]) =>
              h('option', { key: value, value: String(value) }, label)))),
        ]))
      }

      if (error !== '') body.push(h('div', { key: 'error', style: S.error }, error))

      if (result !== null) {
        body.push(summary)
        body.push(h(Regions, {
          key: 'regions',
          regions,
          used,
          active: activeRegion,
          disabled: !canSwitchRegion,
          onPick: value => { if (value !== undefined) rerun(value) },
        }))
        if (busy) {
          body.push(h('div', { key: 'busy1', style: S.skeleton }))
          body.push(h('div', { key: 'busy2', style: S.skeleton }))
        } else if (visible.length === 0) {
          body.push(h('div', { key: 'none', style: S.note }, regions.length === 0 ? L.noText : L.noMatches))
        } else {
          visible.forEach((match, index) => {
            body.push(h(MatchCard, { key: `${match.handle ?? match.family}-${index}`, match, rank: index + 1 }))
          })
          body.push(h('div', { key: 'note', style: S.note }, L.note))
        }
      }

      return h('div', { style: S.root }, [header, ...body])
    }

    return {
      inject: ['slots', 'sidebarRightTabs', 'sidebarRight'],
      apply(ctx) {
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: TAB_ID,
          kind: KIND,
          title: () => L.title,
          keepMounted: true,
          guide: [{
            id: 'open',
            order: 42,
            title: () => L.guideTitle,
            description: () => L.guideDescription,
          }],
        }), 'dsh-myfonts: tab type')

        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: TAB_ID,
          inject: sessionId => ({ sid: sessionId }),
        }, MyFontsTab)), 'dsh-myfonts: tab body')

        if (typeof ctx.inject === 'function') {
          ctx.inject(['commandUi'], scope => {
            try {
              // The entry name must differ from the Host command `/font`:
              // ui-commands synthesises menu candidates and throws
              // `ui-commands: contribution /font collides with a host command`
              // on a name clash — for the whole menu, not just this row, which
              // leaves the composer "+" button unable to open the command list.
              scope.effect(() => scope.commandUi.register({
                name: 'myfonts-panel',
                label: () => L.panelLabel,
                description: () => L.panelDescription,
                available: () => true,
                ui: { kind: 'action', run: () => ctx.sidebarRight.openTab(KIND) },
              }), 'dsh-myfonts: /myfonts-panel entry')
            } catch (error) {
              console.warn('[dsh-myfonts] commandUi registration failed:', error)
            }
          })
        }
      },
    }
  },
})
