#!/usr/bin/env python3
"""Synthetic V6 benchmark. Use ONLY a disposable claim-v6-* SAM stack.
Requires boto3 and authenticated AWS CLI/CloudShell session. Direct Lambda invoke
uses synthetic JWT claims (IAM-authorized test harness, NOT an HTTP API test).
"""
import argparse, base64, csv, json, math, os, pathlib, re, statistics, time
from datetime import datetime, timezone

TERM = '1/2569'
OWNER = 'v6-bench-owner'
INDEX = 'owner-term-index'
OUT = pathlib.Path('infra/out/v6')

def output(stack, region):
    import boto3
    session = boto3.Session(region_name=region)
    cf = session.client('cloudformation')
    info = cf.describe_stacks(StackName=stack)['Stacks'][0]
    if not stack.startswith('claim-v6-') or info['StackName'] != stack:
        raise SystemExit('Only disposable claim-v6-* stacks are allowed')
    table = next(x['OutputValue'] for x in info['Outputs'] if x['OutputKey']=='ClaimsTableName')
    if table != stack+'-Claims':
        raise SystemExit('Unexpected table name')
    return session, table

def row(i):
    # First 10 rows belong to the test owner; rest are other synthetic users.
    owner = OWNER if i < 10 else f'v6-bench-user-{i%100:03d}'
    date = '2026-07-02' if i==0 else '2026-07-03' if i==1 else '2026-07-04'
    hours = 6 if i==1 else 2
    return dict(claimId=f'v6-bench-{i:06d}', ownerSub=owner, term=TERM,
        typeId='T-UG', typeName='Synthetic test compensation', claimantName='Synthetic test only',
        role='อาจารย์', rate=400, amount=400*hours, course='CS361', date=date, round='JUL-2569',
        status='SUBMITTED', hours=hours, attachments=[f'uploads/{owner}/test-{j}.pdf' for j in range(3)],
        createdAt='2026-07-01T00:00:00.000Z', updatedAt='2026-07-01T00:00:00.000Z')

def wait_ready(ddb, table, count, timeout=240):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        indexes=ddb.describe_table(TableName=table)['Table'].get('GlobalSecondaryIndexes',[])
        if any(i['IndexName']==INDEX and i['IndexStatus']=='ACTIVE' for i in indexes):
            def count_rows(index, expr, names, values):
                n=0; key=None
                while True:
                    r=ddb.query(TableName=table, IndexName=index, KeyConditionExpression=expr,
                        ExpressionAttributeNames=names, ExpressionAttributeValues=values, Select='COUNT',
                        **({'ExclusiveStartKey':key} if key else {}))
                    n+=r['Count']; key=r.get('LastEvaluatedKey')
                    if not key:return n
            a=count_rows('term-index','#t = :t',{'#t':'term'},{':t':{'S':TERM}})
            b=count_rows(INDEX,'#o = :o AND #t = :t',{'#o':'ownerSub','#t':'term'}, {':o':{'S':OWNER},':t':{'S':TERM}})
            if a==count and b==10:return
        time.sleep(3)
    raise SystemExit('Index not ready or dataset differs from expected count; use fresh isolated stack')

def seed(args):
    from boto3.dynamodb.types import TypeSerializer
    session,table=output(args.stack,args.region); ddb=session.client('dynamodb'); ser=TypeSerializer()
    totals={}; retries=0
    # No deletes; same IDs are overwritten on retry. Use new stack to reduce dataset size.
    for start in range(0,args.count,25):
        pending={table:[{'PutRequest':{'Item':{k:ser.serialize(v) for k,v in row(i).items()}}} for i in range(start,min(start+25,args.count))]}
        delay=.2
        while pending:
            res=ddb.batch_write_item(RequestItems=pending, ReturnConsumedCapacity='INDEXES')
            for cap in res.get('ConsumedCapacity',[]):
                for idx,units in cap.get('GlobalSecondaryIndexes',{}).items():
                    totals[idx]=totals.get(idx,0)+units.get('CapacityUnits',0)
                totals['base']=totals.get('base',0)+cap.get('Table',{}).get('CapacityUnits',0)
            pending=res.get('UnprocessedItems',{})
            if pending:
                retries+=1
                if delay>10:raise RuntimeError('Excessive unprocessed items')
                time.sleep(delay); delay*=2
    wait_ready(ddb,table,args.count)
    result={'stack':args.stack,'count':args.count,'owner_rows':10,'seed_write_units':totals,'retries':retries}
    OUT.mkdir(parents=True,exist_ok=True)
    (OUT/f'{args.stack}-{args.count}-seed.json').write_text(json.dumps(result,indent=2))
    print(json.dumps(result,indent=2))

def invoke(client,name,body,groups='Teacher'):
    event={'rawPath':'/claims','requestContext':{'http':{'method':'POST'},'authorizer':{'jwt':{'claims':{'sub':OWNER,'cognito:groups':groups,'name':'Synthetic V6 test'}}}},'body':json.dumps(body)}
    start=time.perf_counter()
    res=client.invoke(FunctionName=name,InvocationType='RequestResponse',LogType='Tail',Payload=json.dumps(event).encode())
    payload=json.loads(res['Payload'].read()); elapsed=(time.perf_counter()-start)*1000
    if res.get('FunctionError'):raise RuntimeError('Lambda invocation failed: '+str(payload))
    logs=base64.b64decode(res['LogResult']).decode(errors='replace')
    metrics=[json.loads(m) for m in re.findall(r'V6_VALIDATION (\{[^\n]*?\})',logs)]
    report=re.search(r'REPORT\s+RequestId:.*?\bDuration:\s*([\d.]+) ms\s+Billed Duration:\s*(\d+) ms',logs)
    return payload,metrics,report,elapsed,logs

def run(args):
    session,table=output(args.stack,args.region); ddb=session.client('dynamodb'); client=session.client('lambda'); name=args.stack+'-claim-api'
    cfg=client.get_function_configuration(FunctionName=name)
    if cfg['Environment']['Variables'].get('VALIDATION_MODE') != args.mode:
        raise SystemExit('Lambda mode mismatch; deploy requested mode first')
    if cfg.get('LastUpdateStatus') != 'Successful':raise SystemExit('Lambda update not complete')
    wait_ready(ddb,table,args.count)
    base={'status':'SUBMITTED','typeId':'T-UG','course':'CS361','term':TERM,'date':'2026-07-01','hours':1,'attachments':[f'uploads/{OWNER}/synthetic.pdf'],'dryRun':True}
    cases=[('valid',{},200),('duplicate',{'date':'2026-07-02'},409),('daily_limit',{'date':'2026-07-03','hours':3},400),('missing_docs',{'attachments':[]},400),('different_course_same_day',{'date':'2026-07-02','course':'CS362'},200)]
    checks=[]
    for label,override,expected in cases:
        result,metrics,_,_,_=invoke(client,name,{**base,**override})
        actual=result['statusCode']; body=json.loads(result['body'])
        if actual!=expected or (expected==200 and body.get('ok') is not True):raise RuntimeError(f'{label}: expected {expected}, got {result}')
        checks.append({'case':label,'status':actual,'body':body})
    # Warm-up excluded; sequential validation-only workload, identical payload each mode.
    for _ in range(args.warmup):invoke(client,name,base)
    samples=[]; raw=[]
    for i in range(args.runs):
        payload,metrics,report,elapsed,logs=invoke(client,name,base)
        expected_queries=2 if args.mode=='baseline' else 1
        if payload['statusCode']!=200 or len(metrics)!=expected_queries or not report or any(m['mode']!=args.mode for m in metrics):
            raise RuntimeError(f'Unexpected result/metrics: {payload}\n{logs}')
        samples.append({'sample':i+1,'invoke_ms':round(elapsed,3),'lambda_ms':float(report[1]),'billed_ms':int(report[2]),'cold_start':bool(re.search(r'Init Duration:',logs)),'validation_ms':round(sum(m['ms'] for m in metrics),3),'logical_queries':len(metrics),'ddb_pages':sum(m['pages'] for m in metrics),'items_read':sum(m['items'] for m in metrics),'validation_rru':sum(m['rru'] for m in metrics)})
        raw.append({'sample':i+1,'metrics':metrics,'report':report[0]})
    OUT.mkdir(parents=True,exist_ok=True); prefix=OUT/f'{args.stack}-{args.count}-{args.mode}'
    with prefix.with_suffix('.csv').open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=samples[0]);w.writeheader();w.writerows(samples)
    meta={'stack':args.stack,'region':args.region,'mode':args.mode,'count':args.count,'runs':args.runs,'warmup':args.warmup,'memory_mb':cfg['MemorySize'],'runtime':cfg['Runtime'],'architecture':cfg['Architectures'],'timestamp':datetime.now(timezone.utc).isoformat(),'checks':checks,'raw':raw,'samples':samples}
    prefix.with_suffix('.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2))
    print(prefix.with_suffix('.json'))

def compare(args):
    a,b=[json.loads((OUT/f'{args.stack}-{args.count}-{m}.json').read_text()) for m in ['baseline','optimized']]
    for k in ['stack','region','count','runs','warmup','memory_mb','runtime','architecture','checks']:
        if a[k]!=b[k]:raise SystemExit('Comparison mismatch: '+k)
    def p95(vals):return sorted(vals)[math.ceil(.95*len(vals))-1]
    def stats(data):
        rows=data['samples']; warm=[r for r in rows if not r['cold_start']]
        if not warm:raise SystemExit('No warm samples')
        result={'cold_samples':len(rows)-len(warm),'warm_samples':len(warm)}
        for k in ['invoke_ms','lambda_ms','validation_ms']:
            v=[r[k] for r in warm];result[k+'_p50']=statistics.median(v);result[k+'_p95']=p95(v)
        for k in ['billed_ms','logical_queries','ddb_pages','items_read','validation_rru']:
            result[k+'_mean']=statistics.mean(r[k] for r in rows)
        return result
    sa,sb=stats(a),stats(b); result={}
    for k,x in sa.items():
        y=sb[k];result[k]={'before':x,'after':y,'reduction_pct':round(100*(x-y)/x,2) if x and not k.endswith('_samples') else None}
    # Supply current regional unit prices rather than hardcoding pricing assumptions.
    if args.rru_price is not None:
        result['validation_read_cost_per_10000_usd']={m:s['validation_rru_mean']*10000*args.rru_price/1e6 for m,s in [('before',sa),('after',sb)]}
    (OUT/f'{args.stack}-{args.count}-comparison.json').write_text(json.dumps(result,indent=2))
    print(json.dumps(result,indent=2))

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__); p.add_argument('action',choices=['seed','run','compare']);p.add_argument('--stack',default='claim-v6-test');p.add_argument('--region',default=os.environ.get('AWS_REGION','us-east-1'));p.add_argument('--count',type=int,default=1000);p.add_argument('--mode',choices=['baseline','optimized'],default='baseline');p.add_argument('--runs',type=int,default=50);p.add_argument('--warmup',type=int,default=5);p.add_argument('--rru-price',type=float,help='USD per million RRU');args=p.parse_args()
    if not args.stack.startswith('claim-v6-') or not 10<=args.count<=10000 or not 1<=args.runs<=500 or not 0<=args.warmup<=50 or (args.rru_price is not None and args.rru_price<0):p.error('Use claim-v6-* stack, 10–10000 rows, 1–500 runs, 0–50 warmup and nonnegative pricing')
    {'seed':seed,'run':run,'compare':compare}[args.action](args)
