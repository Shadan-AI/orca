// Run in an isolated interpreter. Only a node-local profile supplies the endpoint and driver.
export const databaseReader = String.raw`
import sys, json, re, pathlib, decimal, datetime, uuid
sys.stdin.reconfigure(encoding='utf-8')
sys.stdout.reconfigure(encoding='utf-8')
p, t, action, selected, offset = json.load(sys.stdin)
driver = p['driver']
name = t['name']
key = t['key']
size = 40
def ident(s):
    if not isinstance(s,str) or not re.fullmatch(r'[\w$\- ]{1,100}', s):
        raise ValueError()
    return s
def value(v):
    if v is None: return None
    if isinstance(v, bytes): raise ValueError()
    if not isinstance(v,(str,int,float,decimal.Decimal,datetime.date,datetime.time,uuid.UUID)) and type(v).__name__ != 'ObjectId':
        raise ValueError()
    s=str(v)
    if len(s)>1200: raise ValueError()
    return s
def fields(all_columns):
    allowed = all_columns if t['columns']=='*' else t['columns']
    if not isinstance(allowed,list) or not set(allowed).issubset(all_columns) or key not in allowed:
        raise ValueError()
    if action=='schema':
        print(json.dumps({'columns':allowed,'key':key},ensure_ascii=False))
        sys.exit(0)
    if key not in selected or not set(selected).issubset(allowed): raise ValueError()
    return selected
def emit(rows):
    out=[]
    for row in rows:
        out.append([value(x) for x in row])
        if len(out)>size: break
    print(json.dumps({'rows':out[:size],'more':len(out)>size},ensure_ascii=False))
def declared():
    if not isinstance(t['columns'],list): raise ValueError()
    return fields(t['columns'])
if driver=='external':
    from importlib.metadata import entry_points
    providers=entry_points(group='orca.world_database',name=p['provider'])
    provider,=providers
    adapter=provider.load()(p['options'])
    cols=fields(list(adapter.columns(name)))
    rows=adapter.read(name,tuple(cols),key,offset,size+1)
    emit(([row[x] for x in cols] for row in rows))
elif driver=='bot' and p['engine']=='mongodb':
    import pymongo
    client=pymongo.MongoClient(host=p['host'],port=p['port'],username=p['user'],password=p['password'],authSource=p['database'],tls=p['tls'],directConnection=True,serverSelectionTimeoutMS=5000,socketTimeoutMS=8000)
    database=client[p['database']]
    if name not in database.list_collection_names(filter={'name':name}): raise ValueError()
    cols=declared()
    docs=database[name].find({}, {**{'_id':0},**dict.fromkeys(cols,1)}).sort(key,1).skip(offset).limit(size+1)
    emit(([row.get(x) for x in cols] for row in docs))
elif driver=='mongodb':
    import pymongo
    c=pymongo.MongoClient(p['url'],serverSelectionTimeoutMS=5000,socketTimeoutMS=8000)[p['database']][name]
    c.database.command('ping')
    cols=declared()
    rows=c.find({}, {**{'_id':0},**dict.fromkeys(cols,1)}).sort(key,1).skip(offset).limit(size+1)
    emit(([row.get(x) for x in cols] for row in rows))
elif driver=='redis':
    import redis
    c=redis.Redis.from_url(p['url'],decode_responses=True,socket_timeout=8)
    c.ping()
    cols=declared()
    keys=t['keys'][offset:offset+size+1]
    emit(([k if x==key else c.hget(k,x) for x in cols] for k in keys if c.exists(k)))
elif driver in ('elasticsearch','opensearch'):
    import urllib.request, urllib.parse
    url=p['url'].rstrip('/')+'/'+urllib.parse.quote(ident(name),safe='')+'/_search'
    def search(body):
        req=urllib.request.Request(url,data=json.dumps(body).encode(),headers={**p.get('headers',{}),'Content-Type':'application/json'})
        return json.load(urllib.request.urlopen(req,timeout=8))['hits']['hits']
    if action=='schema': search({'size':0})
    cols=declared()
    rows=search({'_source':cols,'sort':[{key:'asc'}],'from':offset,'size':size+1})
    emit(([row['_source'].get(x) for x in cols] for row in rows))
elif driver=='neo4j':
    from neo4j import GraphDatabase, READ_ACCESS
    c=GraphDatabase.driver(p['url'],auth=(p['user'],p['password']))
    c.verify_connectivity()
    cols=declared()
    def label(x): return chr(96)+ident(x)+chr(96)
    with c.session(default_access_mode=READ_ACCESS,database=p['database']) as session:
        query='MATCH (n:'+label(name)+') RETURN '+','.join('n.'+label(x) for x in cols)+' ORDER BY n.'+label(key)+' SKIP $offset LIMIT $limit'
        emit(session.run(query,offset=offset,limit=size+1))
else:
    quote='"'
    if driver=='sqlite':
        import sqlite3
        db=sqlite3.connect(pathlib.Path(p['file']).resolve(strict=True).as_uri()+'?mode=ro',uri=True,timeout=4)
        db.execute('PRAGMA query_only=ON')
        db.execute('PRAGMA trusted_schema=OFF')
    elif driver=='bot':
        import ssl
        opts=dict(host=p['host'],port=p['port'],database=p['database'],user=p['user'],password=p['password'])
        tls=ssl.create_default_context() if p['tls'] else None
        if p['engine']=='postgresql':
            import pg8000.dbapi
            db=pg8000.dbapi.connect(**opts,timeout=6,ssl_context=tls or False)
            db.cursor().execute('SET TRANSACTION READ ONLY')
        elif p['engine']=='mysql':
            import pymysql
            class Connection(pymysql.connections.Connection):
                def _request_authentication(self):
                    if tls and not self.server_capabilities & pymysql.constants.CLIENT.SSL:
                        raise ValueError()
                    return super()._request_authentication()
            db=Connection(**opts,connect_timeout=6,read_timeout=6,ssl=tls)
            if tls and not db._secure: raise ValueError()
            db.cursor().execute('START TRANSACTION READ ONLY')
            quote=chr(96)
        else: raise ValueError()
    elif driver=='odbc':
        import pyodbc
        db=pyodbc.connect(p['dsn'],readonly=True,timeout=6)
        quote=db.getinfo(pyodbc.SQL_IDENTIFIER_QUOTE_CHAR)
    elif driver=='jdbc':
        import jaydebeapi
        db=jaydebeapi.connect(p['class'],p['url'],p.get('args',[]),p['jars'])
        db.jconn.setReadOnly(True)
        quote=str(db.jconn.getMetaData().getIdentifierQuoteString())
    elif driver=='sqlalchemy':
        import sqlalchemy
        engine=sqlalchemy.create_engine(p['url'],connect_args=p.get('connectArgs',{}))
        db=engine.raw_connection()
        quote=engine.dialect.identifier_preparer.initial_quote
    elif driver=='duckdb':
        import duckdb
        db=duckdb.connect(p['file'],read_only=True)
    else: raise ValueError()
    if quote not in ('"',chr(96),'['): raise ValueError()
    def q(x): return quote+ident(x)+(']' if quote=='[' else quote)
    table='.'.join(q(x) for x in name.split('.'))
    cursor=db.cursor()
    projection=','.join(q(x) for x in t['columns']) if driver=='bot' else '*'
    cursor.execute('SELECT '+projection+' FROM '+table+' WHERE 1=0')
    cols=fields([str(d[0]) for d in cursor.description])
    sql='SELECT '+','.join(q(x) for x in cols)+' FROM '+table+' ORDER BY '+q(key)
    paged=driver in ('sqlite','duckdb','bot') or (driver=='sqlalchemy' and engine.dialect.name in ('postgresql','mysql','mariadb','sqlite','clickhouse','snowflake'))
    if paged:
        sql+=' LIMIT '+str(size+1)+' OFFSET '+str(offset)
    cursor.execute(sql)
    if not paged:
        while offset>0:
            chunk=min(offset,256)
            if len(cursor.fetchmany(chunk))!=chunk: break
            offset-=chunk
    emit(cursor.fetchmany(size+1))
`
