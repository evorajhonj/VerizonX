Import("env")
import time,os
sequence=int(os.environ.get("VX_SEQUENCE","1"))
assert 1<=sequence<=2147483647
env.Append(CPPDEFINES=[("VX_BUILD_TIME",int(os.environ.get("SOURCE_DATE_EPOCH",time.time()))),("VX_SEQUENCE",sequence)])
