import React, { useEffect, useState } from 'react'
import { Database, FileText, Table2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { useTranslate } from '@/i18n/use-translate'
import { callBotRpc } from '@/lib/bot-hosts'
import type { Bot } from '../../../../../shared/bot-types'
import {
  databaseEngines,
  DatabaseConfig,
  type BotDatabaseManage,
  type DatabaseEngine,
  type DatabaseSummary
} from '../../../../../shared/rpc-contract/bot-database-params'
import { BotAppCaption, BotAppGrid, BotAppLogo, BotAppRow, BotAppRowButton } from './BotAppRow'
import { BotAppStepHeading, BotAppStepHeader } from './BotAppStepParts'

const names = { postgresql: 'PostgreSQL', mysql: 'MySQL', mongodb: 'MongoDB', sqlite: 'SQLite' }
const drivers = { postgresql: 'pg8000', mysql: 'PyMySQL', mongodb: 'PyMongo', sqlite: 'sqlite3' }
const engines: DatabaseEngine[] = ['postgresql', 'mysql', 'mongodb', 'sqlite']
const hostUnavailable = 'HOST'
type Reply = { sources: DatabaseSummary[]; error?: never } | { error: string; sources?: never }
function request(bot: Bot, command: BotDatabaseManage): Promise<Reply> {
  return callBotRpc<Reply>(bot, 'bots.database.manage', command, { timeoutMs: 20000 }).catch(
    () => ({ error: hostUnavailable })
  )
}

export function BotDatabaseApps({
  bot,
  query,
  onAdd
}: {
  bot: Bot
  query: string
  onAdd: (engine: DatabaseEngine) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [sources, setSources] = useState<DatabaseSummary[]>()
  const [removing, setRemoving] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let current = true
    setFailed(false)
    void request(bot, { botId: bot.id, action: 'list' }).then((reply) => {
      if (current) {
        setSources(reply.sources)
        setFailed(!reply.sources)
      }
    })
    return () => {
      current = false
    }
  }, [bot, refresh])
  async function remove(source: string) {
    setBusy(true)
    const reply = await request(bot, { botId: bot.id, action: 'remove', source })
    setBusy(false)
    setFailed(!reply.sources)
    setSources(reply.sources)
    setRemoving(undefined)
  }
  const matches = (text: string) => text.toLowerCase().includes(query.trim().toLowerCase())
  const visible = engines.filter((engine) => matches(names[engine]))
  const saved =
    sources?.filter((entry) =>
      matches([entry.title, names[entry.engine], entry.table].join(' '))
    ) ?? []
  return (
    <>
      {failed && (
        <div role="alert" className="mx-2 mt-3 text-sm text-destructive">
          {t(
            'bots.db.unavailable',
            'Check your connection and Client version, then refresh to confirm the saved connections.'
          )}{' '}
          <Button size="sm" variant="outline" onClick={() => setRefresh((n) => n + 1)}>
            {t('bots.db.retry', 'Refresh')}
          </Button>
        </div>
      )}
      {saved.length > 0 && (
        <>
          <BotAppCaption
            title={t('bots.db.saved', 'Saved on your computer')}
            count={saved.length}
          />
          <BotAppGrid>
            {saved.map((entry) => (
              <BotAppRow
                key={entry.source}
                name={entry.title}
                line={`${names[entry.engine]} · ${entry.table} · ${entry.columns.join(', ')}`}
                added
                logo={<BotAppLogo size="catalog" icon={<Table2 />} />}
                action={
                  removing === entry.source ? (
                    <div className="flex gap-1">
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => setRemoving(undefined)}
                      >
                        {t('bots.db.cancel', 'Cancel')}
                      </Button>
                      <Button
                        size="xs"
                        variant="destructive"
                        disabled={busy}
                        onClick={() => void remove(entry.source)}
                      >
                        {t('bots.db.confirm', 'Confirm removal')}
                      </Button>
                    </div>
                  ) : (
                    <BotAppRowButton disabled={busy} onClick={() => setRemoving(entry.source)}>
                      {t('bots.db.remove', 'Remove')}
                    </BotAppRowButton>
                  )
                }
              />
            ))}
          </BotAppGrid>
        </>
      )}
      <BotAppCaption title={t('bots.db.choose', 'Choose a database')} count={visible.length} />
      <BotAppGrid>
        {visible.map((engine) => (
          <BotAppRow
            key={engine}
            name={names[engine]}
            line={
              engine === 'sqlite'
                ? t('bots.db.local', 'File on the Client computer')
                : t('bots.db.network', 'Read-only account · {{driver}}', {
                    driver: drivers[engine]
                  })
            }
            logo={
              <BotAppLogo size="catalog" icon={engine === 'sqlite' ? <FileText /> : <Database />} />
            }
            action={
              <BotAppRowButton disabled={!sources || busy} onClick={() => onAdd(engine)}>
                {t('bots.connectors.add', 'Add')}
              </BotAppRowButton>
            }
          />
        ))}
      </BotAppGrid>
    </>
  )
}

export function BotDatabaseForm({
  bot,
  engine,
  onBack,
  onClose
}: {
  bot: Bot
  engine: DatabaseEngine
  onBack: () => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  const [tested, setTested] = useState(false)
  const [error, setError] = useState('')
  const [tls, setTls] = useState(true)
  const reset = () => {
    setError('')
    setTested(false)
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) {
      return
    }
    const data = new FormData(event.currentTarget)
    const field = (key: string) => String(data.get(key) ?? '').trim()
    const action =
      event.nativeEvent instanceof SubmitEvent &&
      event.nativeEvent.submitter?.getAttribute('value') === 'save'
        ? 'save'
        : 'test'
    const input = DatabaseConfig.safeParse({
      title: field('title'),
      table: field('table'),
      columns: field('columns')
        .split(/[,，]/)
        .map((value) => value.trim()),
      connection:
        engine === 'sqlite'
          ? { engine, file: field('file') }
          : {
              engine,
              host: field('host'),
              port: Number(field('port')),
              database: field('database'),
              user: field('user'),
              password: data.get('password'),
              tls
            }
    })
    reset()
    if (!input.success) {
      setError(
        t(
          'bots.db.invalid',
          'Check the address and names. Enter 1–24 distinct columns, separated by commas.'
        )
      )
      return
    }
    setBusy(true)
    const reply = await request(bot, { action, botId: bot.id, config: input.data })
    setBusy(false)
    if (reply.sources) {
      if (action === 'save') {
        onBack()
      } else {
        setTested(true)
      }
      return
    }
    const messages: Record<string, string> = {
      DATABASE_PATH: t('bots.db.pathError', 'Use an absolute path on this Client.'),
      DATABASE_DUPLICATE: t(
        'bots.db.duplicate',
        'Choose a unique name or remove an unused connection. Limit 64.'
      ),
      DATABASE_READ_FAILED: t(
        'bots.db.failed',
        'Read failed. Check the address, permissions, columns and Python driver ({{driver}}) on the Client.',
        { driver: drivers[engine] }
      ),
      DATABASE_STORAGE: t(
        'bots.db.storage',
        'The Client could not open its private credential store. Check local storage and key access.'
      )
    }
    setError(
      messages[reply.error] ??
        t(
          'bots.db.unavailable',
          'Check your connection and Client version, then refresh to confirm the saved connections.'
        )
    )
  }
  const input = (name: string, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium">
      {label}
      <Input name={name} required autoComplete="off" {...props} />
    </label>
  )
  return (
    <>
      <BotAppStepHeader onBack={onBack} onClose={onClose} />
      <form
        className="scrollbar-sleek min-h-0 overflow-y-auto px-6 pt-2 pb-5"
        autoComplete="off"
        onChange={reset}
        onSubmit={(event) => void submit(event)}
      >
        <BotAppStepHeading
          logo={<BotAppLogo size="lg" icon={<Database />} />}
          title={names[engine]}
          line={
            bot.agent === 'codebuddy'
              ? t(
                  'bots.db.managedOnly',
                  'Saved encrypted on your computer for new personal chats. WorkBuddy automations cannot read this connection.'
                )
              : t(
                  'bots.db.help',
                  'Save encrypted on your computer. Allow {{bot}} to read the selected fields in new chats and automations.',
                  { bot: bot.name }
                )
          }
        />
        <fieldset disabled={busy} className="flex flex-col gap-3">
          {input('title', t('bots.db.title', 'Connection name'), {
            maxLength: 80,
            autoFocus: true
          })}
          {engine === 'sqlite' ? (
            input('file', t('bots.db.path', 'Absolute file path on the Client'), {
              placeholder: t('bots.db.fileExample', '/data/inventory.db')
            })
          ) : (
            <>
              <div className="grid grid-cols-[1fr_6rem] gap-3">
                {input('host', t('bots.db.host', 'Host'), {
                  placeholder: t('bots.db.hostExample', 'db.example.com')
                })}
                {input('port', t('bots.db.port', 'Port'), {
                  type: 'number',
                  min: 1,
                  max: 65535,
                  defaultValue: databaseEngines[engine]
                })}
              </div>
              {input('database', t('bots.db.database', 'Database name'))}
              <div className="grid grid-cols-2 gap-3">
                {input('user', t('bots.db.user', 'Read-only user'))}
                {input('password', t('bots.db.password', 'Password'), {
                  type: 'password',
                  autoComplete: 'new-password'
                })}
              </div>
              <label className="flex items-center gap-2 text-xs">
                <Checkbox
                  checked={tls}
                  onCheckedChange={(value) => {
                    reset()
                    setTls(value === true)
                  }}
                />{' '}
                {t('bots.db.tls', 'Verify the server certificate (TLS)')}
              </label>
              {!tls && (
                <p className="text-xs text-destructive">
                  {t(
                    'bots.db.insecure',
                    'The database connection may expose credentials and data. Use only on a trusted private network.'
                  )}
                </p>
              )}
            </>
          )}
          {input(
            'table',
            engine === 'mongodb'
              ? t('bots.db.collection', 'Collection')
              : t('bots.db.table', 'Table or view'),
            { placeholder: t('bots.db.tableExample', 'inventory') }
          )}
          {input('columns', t('bots.db.fields', 'Allowed columns, unique key first'), {
            placeholder: engine === 'mongodb' ? '_id, name, status' : 'id, name, status'
          })}
          <p className="text-xs text-muted-foreground">
            {t(
              'bots.db.scope',
              'Use commas. Test and save both read up to 40 rows locally. Query results can be sent to the model.'
            )}
          </p>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          {tested && (
            <p role="status" className="text-xs">
              {t('bots.db.success', 'Read succeeded. Connection not saved yet.')}
            </p>
          )}
          <div className="flex items-center justify-end gap-2">
            <Button type="submit" value="test" variant="outline">
              {t('bots.db.test', 'Test connection')}
            </Button>
            <Button type="submit" value="save">
              {busy ? t('bots.db.checking', 'Checking…') : t('bots.db.save', 'Save to Client')}
            </Button>
          </div>
        </fieldset>
      </form>
    </>
  )
}
