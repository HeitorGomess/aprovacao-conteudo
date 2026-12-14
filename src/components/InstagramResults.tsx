import { useMemo, useState, type ReactNode } from 'react';
import type { DailyPoint, InstagramInsights, InstagramMedia } from '../features/queue-repost/instagramService';
import { FORMAT_LABELS, WEEKDAYS, WEEKDAY_NAMES, formatNumber, type RepostFormat } from '../features/queue-repost/queueData';

/**
 * Resultados de Agendar posts: tudo o que o Instagram entrega sobre o perfil conectado,
 * explicado em linguagem simples. Os dados chegam prontos (insights da Edge Function ou do modo demo).
 */

interface InstagramResultsProps {
  insights: InstagramInsights;
  handle: string;
  loading: boolean;
  demo: boolean;
  autoRefreshMinutes: number;
  onRefresh: () => void;
}

const KPI_INFO: Array<[string, string, string]> = [
  ['reach', 'Alcance', 'Quantas pessoas diferentes viram algo do seu perfil.'],
  ['views', 'Visualizações', 'Quantas vezes seus conteúdos apareceram na tela (a mesma pessoa conta mais de uma vez).'],
  ['accounts_engaged', 'Contas que interagiram', 'Pessoas que curtiram, comentaram, salvaram, compartilharam ou responderam.'],
  ['total_interactions', 'Interações', 'Soma de curtidas, comentários, salvamentos, compartilhamentos e respostas.'],
  ['profile_views', 'Visitas ao perfil', 'Quantas vezes abriram a página do seu perfil.'],
  ['website_clicks', 'Cliques no link da bio', 'Quantas vezes clicaram no link do perfil.'],
  ['likes', 'Curtidas', 'Corações recebidos nos conteúdos.'],
  ['comments', 'Comentários', 'Comentários recebidos nos conteúdos.'],
  ['saves', 'Salvamentos', 'Quantas vezes guardaram um post para ver depois: sinal forte de conteúdo útil.'],
  ['shares', 'Compartilhamentos', 'Quantas vezes enviaram seus posts para outras pessoas.'],
];

const GENDER_LABELS: Record<string, string> = { F: 'Mulheres', M: 'Homens', U: 'Não informado' };
const HOUR_BLOCKS: Array<[string, number, number, string]> = [
  ['Madrugada (0h–6h)', 0, 6, 'de madrugada'], ['Manhã (6h–11h)', 6, 11, 'de manhã'], ['Almoço (11h–14h)', 11, 14, 'na hora do almoço'],
  ['Tarde (14h–18h)', 14, 18, 'à tarde'], ['Noite (18h–22h)', 18, 22, 'à noite'], ['Fim da noite (22h–0h)', 22, 24, 'no fim da noite'],
];

type SortKey = 'timestamp' | 'reach' | 'views' | 'likes' | 'comments' | 'saves' | 'shares' | 'rate';

const reachOf = (item: InstagramMedia) => item.reach ?? item.views ?? 0;
const interactionsOf = (item: InstagramMedia) => item.interactions ?? item.likes + item.comments + (item.saves ?? 0) + (item.shares ?? 0);
const rateOf = (item: InstagramMedia) => (reachOf(item) ? interactionsOf(item) / reachOf(item) : 0);
const percent = (value: number) => `${(value * 100).toFixed(1).replace('.', ',')}%`;
const average = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

function regionName(code: string): string {
  try {
    return new Intl.DisplayNames(['pt-BR'], { type: 'region' }).of(code) || code;
  } catch {
    return code;
  }
}

function titleOf(item: InstagramMedia): string {
  const line = item.caption.split('\n').map((text) => text.trim()).find(Boolean) || 'Sem legenda';
  return line.length > 70 ? `${line.slice(0, 67).trimEnd()}…` : line;
}

function Bars({ label, points, unit, emptyText }: { label: string; points: DailyPoint[]; unit: string; emptyText: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!points.length) return <p className="muted">{emptyText}</p>;
  const max = Math.max(1, ...points.map((point) => point.value));
  const total = points.reduce((sum, point) => sum + point.value, 0);
  const shown = hover != null ? points[hover] : null;
  const dateLabel = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');
  return (
    <div className="ig-bars-wrap">
      <p className="ig-bars-readout" aria-live="polite">
        {shown ? <><b>{formatNumber(shown.value)}</b> {unit} em {dateLabel(shown.date)}</> : <>Total: <b>{formatNumber(total)}</b> {unit} · média de {formatNumber(Math.round(total / points.length))} por dia</>}
      </p>
      <div className="ig-bars" role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
        {points.map((point, index) => (
          <span key={point.date} className={hover === index ? 'is-hover' : ''} onMouseEnter={() => setHover(index)} onFocus={() => setHover(index)} tabIndex={0} aria-label={`${dateLabel(point.date)}: ${point.value}`}>
            <i style={{ height: `${Math.max(2, (point.value / max) * 100)}%` }} />
          </span>
        ))}
      </div>
      <div className="ig-bars-axis"><span>{dateLabel(points[0].date)}</span><span>{dateLabel(points[points.length - 1].date)}</span></div>
    </div>
  );
}

function ShareList({ items, total, format = (label) => label }: { items: Array<{ label: string; value: number }>; total: number; format?: (label: string) => string }) {
  const max = Math.max(1, ...items.map((item) => item.value));
  return (
    <div className="ig-share-list">
      {items.map((item) => (
        <div key={item.label} className="ig-share-row">
          <span>{format(item.label)}</span>
          <span className="qr-track qr-track-accent"><i style={{ width: `${(item.value / max) * 100}%` }} /></span>
          <b>{total ? percent(item.value / total) : formatNumber(item.value)}</b>
        </div>
      ))}
    </div>
  );
}

function Box({ title, hint, children, wide = false }: { title: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`qr-box${wide ? ' ig-wide' : ''}`}>
      <h4>{title}</h4>
      {hint && <small>{hint}</small>}
      {children}
    </div>
  );
}

export default function InstagramResults({ insights, handle, loading, demo, autoRefreshMinutes, onRefresh }: InstagramResultsProps) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'timestamp', desc: true });
  const [formatFilter, setFormatFilter] = useState<RepostFormat | ''>('');
  const { current, previous } = insights.account;
  const media = useMemo(() => insights.media.filter((item) => item.timestamp), [insights.media]);

  const analysis = useMemo(() => {
    const local = (item: InstagramMedia) => new Date(item.timestamp);
    const byWeekday = WEEKDAYS.map((_, weekday) => {
      const items = media.filter((item) => local(item).getDay() === weekday);
      return { weekday, count: items.length, reach: average(items.map(reachOf)), rate: average(items.map(rateOf)) };
    });
    const byBlock = HOUR_BLOCKS.map(([label, from, to, phrase]) => {
      const items = media.filter((item) => { const hour = local(item).getHours(); return hour >= from && hour < to; });
      return { label, phrase, count: items.length, reach: average(items.map(reachOf)), rate: average(items.map(rateOf)) };
    });
    const byFormat = (Object.keys(FORMAT_LABELS) as RepostFormat[]).map((format) => {
      const items = media.filter((item) => item.type === format);
      return {
        format,
        count: items.length,
        reach: average(items.map(reachOf)),
        rate: average(items.map(rateOf)),
        saves: average(items.map((item) => item.saves ?? 0)),
        shares: average(items.map((item) => item.shares ?? 0)),
      };
    });
    const withData = <T extends { count: number }>(list: T[]) => list.filter((item) => item.count > 0);
    const bestWeekday = [...withData(byWeekday)].sort((a, b) => b.reach - a.reach)[0];
    const bestBlock = [...withData(byBlock)].sort((a, b) => b.reach - a.reach)[0];
    const bestFormat = [...withData(byFormat)].sort((a, b) => b.reach - a.reach)[0];
    let peak = { weekday: 0, hour: 19, value: -1 };
    insights.heatmap.forEach((row, weekday) => row.forEach((value, hour) => { if (value > peak.value) peak = { weekday, hour, value }; }));
    const last30 = media.filter((item) => Date.now() - new Date(item.timestamp).getTime() <= 30 * 24 * 3600 * 1000);
    const top = [...media].sort((a, b) => reachOf(b) - reachOf(a))[0];
    return { byWeekday, byBlock, byFormat, bestWeekday, bestBlock, bestFormat, peak, last30, top, avgRate: average(media.map(rateOf)) };
  }, [media, insights.heatmap]);

  const change = (key: string): number | null => (key in current && previous[key] ? Math.round((current[key] / previous[key] - 1) * 100) : null);
  const reachChange = change('reach');

  const summary: ReactNode[] = [];
  if ('reach' in current) {
    summary.push(<>Nos últimos 30 dias, <b>{formatNumber(current.reach)} pessoas</b> viram o seu conteúdo{reachChange != null && <> — {reachChange >= 0 ? <b className="qr-up">{reachChange}% a mais</b> : <b className="qr-down">{Math.abs(reachChange)}% a menos</b>} que nos 30 dias anteriores</>}.</>);
  }
  if (analysis.last30.length) summary.push(<>Você publicou <b>{analysis.last30.length} {analysis.last30.length === 1 ? 'vez' : 'vezes'}</b> nos últimos 30 dias (cerca de {(analysis.last30.length / 4.3).toFixed(1).replace('.', ',')} por semana).</>);
  if (analysis.bestFormat) summary.push(<>O formato que mais alcança pessoas é <b>{FORMAT_LABELS[analysis.bestFormat.format]}</b>: em média {formatNumber(Math.round(analysis.bestFormat.reach))} contas por publicação.</>);
  summary.push(<>Seu público fica mais online na <b>{WEEKDAY_NAMES[analysis.peak.weekday]}, por volta das {String(analysis.peak.hour).padStart(2, '0')}h</b>{insights.bestTimesSource === 'online_followers' ? '' : ' (estimado pelo engajamento dos seus posts)'}.</>);
  if (analysis.bestWeekday && analysis.bestBlock) summary.push(<>Entre os seus posts, os que mais alcançaram pessoas foram os publicados na <b>{WEEKDAY_NAMES[analysis.bestWeekday.weekday]}</b> e os publicados <b>{analysis.bestBlock.phrase}</b>.</>);
  if (media.length) summary.push(<>Em média, <b>{percent(analysis.avgRate)}</b> de quem vê um post interage com ele (curte, comenta, salva ou compartilha).</>);
  if (analysis.top) summary.push(<>Seu post de maior alcance foi “{titleOf(analysis.top)}”, com {formatNumber(reachOf(analysis.top))} contas alcançadas.</>);

  const sortValue = (item: InstagramMedia, key: SortKey): number => {
    if (key === 'timestamp') return new Date(item.timestamp).getTime();
    if (key === 'rate') return rateOf(item);
    if (key === 'reach') return reachOf(item);
    return (item[key] as number | null) ?? -1;
  };
  const rows = media
    .filter((item) => !formatFilter || item.type === formatFilter)
    .sort((a, b) => (sortValue(a, sort.key) - sortValue(b, sort.key)) * (sort.desc ? -1 : 1));
  const header = (key: SortKey, label: string) => (
    <th aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : undefined}>
      <button onClick={() => setSort({ key, desc: sort.key === key ? !sort.desc : true })} type="button">{label}{sort.key === key ? (sort.desc ? ' ▼' : ' ▲') : ''}</button>
    </th>
  );

  const demographics = insights.demographics || {};
  const followerTotal = (demographics.gender || []).reduce((sum, item) => sum + item.value, 0) || insights.profile.followers || 0;
  const hours = Array.from({ length: 17 }, (_, index) => index + 7);
  const maxWeekdayReach = Math.max(1, ...analysis.byWeekday.map((item) => item.reach));
  const maxBlockReach = Math.max(1, ...analysis.byBlock.map((item) => item.reach));
  const maxFormatReach = Math.max(1, ...analysis.byFormat.map((item) => item.reach));
  const fetchedAt = new Date(insights.fetchedAt);

  return (
    <div className="ig-results">
      <div className="qr-row qr-row-between">
        <div>
          <h3 className="qr-section-title">Resultados de {handle}</h3>
          <p className="muted ig-updated">
            {demo ? 'Dados de exemplo.' : <>Atualizado às {fetchedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} de {fetchedAt.toLocaleDateString('pt-BR')} · atualiza sozinho a cada {autoRefreshMinutes} min</>}
          </p>
        </div>
        <button className="button" disabled={loading} onClick={onRefresh} type="button">{loading ? 'Atualizando…' : 'Atualizar agora'}</button>
      </div>

      <div className="qr-help ig-summary">
        <strong>Resumo em poucas palavras</strong>
        <ul>{summary.map((line, index) => <li key={index}>{line}</li>)}</ul>
      </div>

      <h4 className="ig-heading">Números do perfil · últimos 30 dias</h4>
      <div className="qr-kpis ig-kpis">
        <div className="qr-kpi">
          <small>Seguidores</small>
          <b>{insights.profile.followers != null ? formatNumber(insights.profile.followers) : '—'}</b>
          <span className="muted">Total de pessoas que seguem o perfil hoje.</span>
        </div>
        {insights.profile.mediaCount != null && (
          <div className="qr-kpi">
            <small>Publicações</small>
            <b>{formatNumber(insights.profile.mediaCount)}</b>
            <span className="muted">Total de posts no perfil desde o início.</span>
          </div>
        )}
        {KPI_INFO.filter(([key]) => key in current).map(([key, label, info]) => {
          const delta = change(key);
          return (
            <div key={key} className="qr-kpi">
              <small>{label}</small>
              <b>{formatNumber(current[key])}</b>
              {delta != null && <span className={delta >= 0 ? 'qr-up' : 'qr-down'}>{delta >= 0 ? '▲ +' : '▼ '}{delta}% vs 30 dias anteriores</span>}
              <span className="muted">{info}</span>
            </div>
          );
        })}
      </div>

      <div className="qr-two">
        <Box title="Pessoas alcançadas por dia" hint="Últimos 30 dias · passe o mouse nas barras">
          <Bars label="Alcance por dia" points={insights.daily?.reach || []} unit="contas alcançadas" emptyText="O Instagram ainda não liberou o alcance dia a dia. Toque em Atualizar agora." />
        </Box>
        <Box title="Novos seguidores por dia" hint="Últimos 30 dias · passe o mouse nas barras">
          <Bars label="Novos seguidores por dia" points={insights.daily?.followers || []} unit="novos seguidores" emptyText="O Instagram só mostra seguidores por dia para contas com 100+ seguidores." />
        </Box>
      </div>

      <h4 className="ig-heading">Quando postar</h4>
      <div className="qr-two">
        <Box title="Melhor horário para postar em cada dia" hint={insights.bestTimesSource === 'online_followers' ? 'Pelos horários em que seus seguidores ficam online' : insights.bestTimesSource === 'engagement' ? 'Pelo engajamento dos seus posts em cada horário' : 'Horários de referência (o perfil ainda tem poucos dados)'}>
          <div className="ig-week-times">
            {WEEKDAYS.map((weekday, index) => (
              <div key={weekday} className={index === analysis.peak.weekday ? 'is-best' : ''}>
                <b>{weekday}</b>
                <span>{(insights.bestTimes[index] || []).join(' · ') || '—'}</span>
              </div>
            ))}
          </div>
        </Box>
        <Box title="Quando seu público está online" hint="Quanto mais escuro, mais gente ativa · horário de Brasília">
          <div className="qr-heat ig-heat">
            <span />
            {WEEKDAYS.map((weekday) => <span key={weekday}>{weekday}</span>)}
            {hours.map((hour) => (
              <HeatRow key={hour} hour={hour} values={WEEKDAYS.map((_, weekday) => insights.heatmap[weekday]?.[hour] ?? 0)} />
            ))}
          </div>
        </Box>
      </div>
      <div className="qr-two">
        <Box title="Alcance médio por dia da semana em que você postou" hint={`Baseado nos seus ${media.length} posts mais recentes`}>
          {analysis.byWeekday.map((item) => (
            <div key={item.weekday} className="qr-bar-row">
              <span>{WEEKDAY_NAMES[item.weekday]}<small>{item.count ? `${formatNumber(Math.round(item.reach))} contas · ${item.count} post(s)` : 'nenhum post'}</small></span>
              <span className="qr-track qr-track-accent"><i style={{ width: `${(item.reach / maxWeekdayReach) * 100}%` }} /></span>
            </div>
          ))}
        </Box>
        <Box title="Alcance médio por horário em que você postou" hint="Horário de Brasília">
          {analysis.byBlock.map((item) => (
            <div key={item.label} className="qr-bar-row">
              <span>{item.label}<small>{item.count ? `${formatNumber(Math.round(item.reach))} contas · ${item.count} post(s)` : 'nenhum post'}</small></span>
              <span className="qr-track qr-track-accent"><i style={{ width: `${(item.reach / maxBlockReach) * 100}%` }} /></span>
            </div>
          ))}
        </Box>
      </div>

      <h4 className="ig-heading">O que funciona melhor</h4>
      <Box title="Comparação por formato" hint="Média por publicação" wide>
        <div className="ig-table-scroll">
          <table className="ig-table">
            <thead><tr><th>Formato</th><th>Posts</th><th>Alcance médio</th><th>Engajamento</th><th>Salvamentos</th><th>Compartilhamentos</th></tr></thead>
            <tbody>
              {analysis.byFormat.map((item) => (
                <tr key={item.format}>
                  <td><b>{FORMAT_LABELS[item.format]}</b></td>
                  <td>{item.count}</td>
                  <td><span className="ig-inline-bar"><i style={{ width: `${(item.reach / maxFormatReach) * 100}%` }} /></span>{item.count ? formatNumber(Math.round(item.reach)) : '—'}</td>
                  <td>{item.count ? percent(item.rate) : '—'}</td>
                  <td>{item.count ? formatNumber(Math.round(item.saves)) : '—'}</td>
                  <td>{item.count ? formatNumber(Math.round(item.shares)) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="qr-note">Engajamento = de cada 100 pessoas que viram, quantas curtiram, comentaram, salvaram ou compartilharam.</p>
      </Box>

      <h4 className="ig-heading">Quem é o seu público</h4>
      {Object.values(demographics).some((list) => list && list.length) ? (
        <div className="ig-four">
          {demographics.gender?.length ? <Box title="Gênero"><ShareList items={demographics.gender} total={followerTotal} format={(label) => GENDER_LABELS[label] || label} /></Box> : null}
          {demographics.age?.length ? <Box title="Idade"><ShareList items={demographics.age} total={followerTotal} format={(label) => `${label} anos`} /></Box> : null}
          {demographics.city?.length ? <Box title="Principais cidades"><ShareList items={demographics.city.slice(0, 6)} total={followerTotal} format={(label) => label.split(',')[0]} /></Box> : null}
          {demographics.country?.length ? <Box title="Principais países"><ShareList items={demographics.country.slice(0, 5)} total={followerTotal} format={regionName} /></Box> : null}
        </div>
      ) : (
        <p className="muted">O Instagram ainda não liberou idade, gênero e cidades do público. Esse dado aparece para contas com 100+ seguidores; toque em Atualizar agora para buscar de novo.</p>
      )}

      <h4 className="ig-heading">Todas as publicações</h4>
      <Box title={`${rows.length} publicações recentes`} hint="Clique no nome da coluna para ordenar · clique no post para abrir no Instagram" wide>
        <div className="qr-chips" role="group" aria-label="Filtrar por formato">
          {([['', 'Todos'], ['reels', 'Reels'], ['carrossel', 'Carrosséis'], ['post', 'Posts']] as Array<[RepostFormat | '', string]>).map(([value, label]) => (
            <button key={label} aria-pressed={formatFilter === value} className="qr-chip" onClick={() => setFormatFilter(value)} type="button">{label}</button>
          ))}
        </div>
        <div className="ig-table-scroll">
          <table className="ig-table ig-posts">
            <thead>
              <tr>
                {header('timestamp', 'Publicado em')}
                <th>Post</th>
                {header('reach', 'Alcance')}
                {header('views', 'Visualizações')}
                {header('likes', 'Curtidas')}
                {header('comments', 'Comentários')}
                {header('saves', 'Salvos')}
                {header('shares', 'Compart.')}
                {header('rate', 'Engajamento')}
                <th>Tempo assistido</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => {
                const date = new Date(item.timestamp);
                return (
                  <tr key={item.id}>
                    <td className="ig-when"><b>{date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })}</b><small>{WEEKDAYS[date.getDay()]} · {date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</small></td>
                    <td className="ig-post">
                      {item.thumbnail ? <img alt="" loading="lazy" referrerPolicy="no-referrer" src={item.thumbnail} /> : <span className="ig-post-ph" aria-hidden="true" />}
                      <span>
                        {item.permalink ? <a href={item.permalink} rel="noreferrer" target="_blank">{titleOf(item)}</a> : <b>{titleOf(item)}</b>}
                        <small>{FORMAT_LABELS[item.type]}</small>
                      </span>
                    </td>
                    <td><b>{formatNumber(reachOf(item))}</b></td>
                    <td>{item.views != null ? formatNumber(item.views) : '—'}</td>
                    <td>{formatNumber(item.likes)}</td>
                    <td>{formatNumber(item.comments)}</td>
                    <td>{item.saves != null ? formatNumber(item.saves) : '—'}</td>
                    <td>{item.shares != null ? formatNumber(item.shares) : '—'}</td>
                    <td>{reachOf(item) ? percent(rateOf(item)) : '—'}</td>
                    <td>{item.avgWatchMs ? `${Math.round(item.avgWatchMs / 1000)}s em média` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Box>

      {insights.warnings.length > 0 && <div className="qr-help"><strong>Observações do Instagram</strong><ul>{insights.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></div>}
    </div>
  );
}

function HeatRow({ hour, values }: { hour: number; values: number[] }) {
  return (
    <>
      <span>{String(hour).padStart(2, '0')}h</span>
      {values.map((value, index) => (
        <i key={index} className={value > 0.85 ? 'qr-best' : ''} style={{ opacity: 0.12 + value * 0.88 }} title={`${WEEKDAYS[index]} ${String(hour).padStart(2, '0')}h: ${Math.round(value * 100)}% do pico`} />
      ))}
    </>
  );
}
