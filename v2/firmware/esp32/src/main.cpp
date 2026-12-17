// Classic ESP32, dual OTA partitions. Outputs are inhibited until enrolled and leased.
#include <Arduino.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <WiFi.h>
#include <ETH.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <Update.h>
#include <Ed25519.h>
#include <mbedtls/sha256.h>
#include <esp_system.h>
#include <esp_timer.h>
#define VX_STR1(x) #x
#define VX_STR(x) VX_STR1(x)
#include <sys/time.h>
#ifndef VX_SEQUENCE
#define VX_SEQUENCE 1
#endif
static constexpr int coin=32, note=33, gate=13, lamp=14;
static const char url[]="https://10.15.0.1:8790/api/v2/";
Preferences store;
String token,ca,lease,linkType,queued;
volatile uint32_t lastGood;
uint32_t station,lastPoll,leaseAt,retryAt;
bool serialInput,notes,led,activeLow=true,quick,armed,validProfile;
uint16_t delayMs,quietMs;
uint8_t counts[3],bills[3],pub[32];
portMUX_TYPE mux=portMUX_INITIALIZER_UNLOCKED;
struct Channel {uint32_t last;uint16_t gap,count;};
volatile Channel inputs[2];
volatile bool enabled;
void IRAM_ATTR signalEdge(int k){
  portENTER_CRITICAL_ISR(&mux);
  volatile Channel &c=inputs[k];
  uint32_t t=millis();
  if(enabled && (!k || notes) && (!c.count || t-c.last>=c.gap)){
    if(c.count<501)c.count++;
    c.last=t;
  }
  portEXIT_CRITICAL_ISR(&mux);
}
void IRAM_ATTR onCoin(){signalEdge(0);}
void IRAM_ATTR onNote(){signalEdge(1);}
void inhibit(){
  enabled=false;
  digitalWrite(gate,activeLow?HIGH:LOW);
  digitalWrite(lamp,LOW);
}
String hexOf(const uint8_t *bytes,size_t len){
  const char *h="0123456789abcdef";String out;out.reserve(len*2);
  for(size_t i=0;i<len;i++){out+=h[bytes[i]>>4];out+=h[bytes[i]&15];}
  return out;
}
bool decodeKey(String s){
  if(s.length()!=64)return false;
  for(int i=0;i<32;i++){
    char *end;String pair=s.substring(2*i,2*i+2);
    pub[i]=strtol(pair.c_str(),&end,16);
    if(*end||!isxdigit(pair[0])||!isxdigit(pair[1]))return false;
  }
  return true;
}
void offline(){
  inhibit();armed=false;lease="";
  portENTER_CRITICAL(&mux);
  inputs[0].count=inputs[1].count=0;
  portEXIT_CRITICAL(&mux);
}
#ifdef VX_QEMU_TLS
#include "qemu_tls.h"
#elif defined(VX_QEMU_TRANSPORT)
// Isolated emulator only. No network interfaces; private stdio pipe to the VM test harness.
struct EmulatedDownload {
  int size;
  int getSize(){return size;}
  size_t readBytes(uint8_t *dst,size_t n){
    Serial.printf("VX_READ %u\n",unsigned(n));
    return Serial.readBytes(dst,n);
  }
};
bool request(const String &body,DynamicJsonDocument &out){
  Serial.println("VX_POST "+token+" "+body);
  String line=Serial.readStringUntil('\n');
  return !deserializeJson(out,line);
}
#else
bool request(const String &body,DynamicJsonDocument &out){
  WiFiClientSecure socket;socket.setCACert(ca.c_str());socket.setHandshakeTimeout(4);
  HTTPClient h;h.setTimeout(2500);h.setConnectTimeout(2000);
  if(!h.begin(socket,String(url)+"reader"))return false;
  h.addHeader("Authorization","Bearer "+token);
  h.addHeader("Content-Type","application/json");h.addHeader("X-VX2","local");
  int code=h.POST(body);
  bool ok=code==200 && h.getSize()>0 && h.getSize()<=4096 && !deserializeJson(out,h.getString());
  h.end();return ok;
}
#endif
void ota(const String &release){
  int split=release.indexOf(':');
  if(split<1||release.length()!=split+65)return;
  uint32_t seq=strtoul(release.c_str(),nullptr,10);
  if(seq<=VX_SEQUENCE||seq<=store.getUInt("floor",0))return;
#ifdef VX_QEMU_TLS
  SecurePipe h;
  if(!h.open(""))return;
  auto *stream=&h;
#elif defined(VX_QEMU_TRANSPORT)
  Serial.println("VX_GET "+release);
  EmulatedDownload h{int(Serial.readStringUntil('\n').toInt())};
  auto *stream=&h;
#else
  WiFiClientSecure socket;socket.setCACert(ca.c_str());
  HTTPClient h;h.setTimeout(5000);
  if(!h.begin(socket,String(url)+"reader/image/"+String(station)))return;
  h.addHeader("Authorization","Bearer "+token);
  if(h.GET()!=200)return;
  auto *stream=h.getStreamPtr();
#endif
  uint8_t header[108];
  if(stream->readBytes(header,sizeof(header))!=sizeof(header)||memcmp(header,"VX60",4))return;
  uint32_t version,size;memcpy(&version,header+4,4);memcpy(&size,header+8,4);
  if(version!=seq||size<1024||size>1966080||h.getSize()!=int(size+108)
    ||!Ed25519::verify(header+44,pub,header,44))return;
  if(!Update.begin(size,U_FLASH))return;
  mbedtls_sha256_context hash,full;
  mbedtls_sha256_init(&hash);mbedtls_sha256_init(&full);
  mbedtls_sha256_starts_ret(&hash,0);mbedtls_sha256_starts_ret(&full,0);
  mbedtls_sha256_update_ret(&full,header,sizeof(header));
  uint8_t buf[1024],sum[32],all[32];uint32_t left=size;
  while(left){
    size_t len=stream->readBytes(buf,min(left,(uint32_t)sizeof(buf)));
    if(!len)break;
    mbedtls_sha256_update_ret(&hash,buf,len);mbedtls_sha256_update_ret(&full,buf,len);
    if(Update.write(buf,len)!=len)break;
    left-=len;
  }
  mbedtls_sha256_finish_ret(&hash,sum);mbedtls_sha256_finish_ret(&full,all);
  mbedtls_sha256_free(&hash);mbedtls_sha256_free(&full);
  if(left||memcmp(sum,header+12,32)||hexOf(all,32)!=release.substring(split+1)){Update.abort();return;}
  if(Update.end() && Update.isFinished())ESP.restart();
}
void configure(JsonObject cfg){
  inhibit();
  if(validProfile && !serialInput)detachInterrupt(coin);
  if(validProfile && notes)detachInterrupt(note);
  activeLow=cfg["relay_low"];inhibit();pinMode(gate,OUTPUT);
  serialInput=cfg["mode"]=="serial";notes=cfg["notes"];led=cfg["led"];quick=cfg["quick"];
  delayMs=cfg["delay"];inputs[0].gap=cfg["debounce"];inputs[1].gap=cfg["note_gap"];
  quietMs=max(240,int(max(inputs[0].gap,inputs[1].gap))+120);
  for(int i=0;i<3;i++)bills[i]=cfg["note_counts"][i];
  int mode=cfg["bias"]=="up"?INPUT_PULLUP:cfg["bias"]=="down"?INPUT_PULLDOWN:INPUT;
  int edge=cfg["edge"]=="rising"?RISING:FALLING;
  if(serialInput){Serial2.begin(9600,SERIAL_8N1,coin,17);}
  else{Serial2.end();pinMode(coin,mode);attachInterrupt(coin,onCoin,edge);}
  pinMode(note,mode);if(notes)attachInterrupt(note,onNote,edge);
  validProfile=true;
}
void poll(){
  DynamicJsonDocument reply(6144);
  if(queued.length()){
    inhibit();
    if(request(queued,reply)&&reply["accepted"]==true&&store.remove("pending"))queued="";
    return;
  }
  StaticJsonDocument<256> hello;
  hello["station"]=station;
  JsonObject hw=hello.createNestedObject("hardware");
  hw["board"]="ESP32";hw["interface"]=linkType;hw["uptime"]=millis()/1000;hw["firmware"]=String(VX_SEQUENCE);
  String body;serializeJson(hello,body);
  if(!request(body,reply)){offline();return;}
  if(reply["pending"]==true){
    String next=reply["token"].as<String>();
    if(next.length()==64&&store.putString("token",next))token=next;
    Serial.printf("Approval fingerprint: %s\n",reply["fingerprint"].as<const char*>());
    offline();return;
  }
  auto cfg=reply["profile"].as<JsonObject>();
  if(cfg.isNull()||cfg["board"]!="ESP32"||cfg["link"]!=linkType||reply["online"]!=true){offline();return;}
  static String settings;String raw;serializeJson(cfg,raw);
  if(raw!=settings){offline();configure(cfg);settings=raw;}
  for(int i=0;i<3;i++)counts[i]=reply["counts"][i];
  String next=reply["lease"]|"";
  if(!next.length()){
    offline();
    if(reply["release"].is<const char*>()&&uint32_t(millis()-retryAt)>30000){
      retryAt=millis();ota(reply["release"].as<String>());
    }
    return;
  }
  if(next!=lease){offline();lease=next;leaseAt=millis();}
  lastGood=millis();armed=true;
}
void setup(){
  pinMode(gate,INPUT);pinMode(lamp,OUTPUT);digitalWrite(lamp,LOW);
#if defined(VX_QEMU_TRANSPORT) || defined(VX_QEMU_TLS)
  Serial.setRxBufferSize(4096);
#endif
  Serial.begin(115200);Serial.setTimeout(3000);
  Serial.println("VerizonX-ESP32:" VX_STR(VX_SEQUENCE));
  static esp_timer_handle_t watchdog;
  esp_timer_create_args_t args={};
  args.callback=[](void*){if(enabled && uint32_t(millis()-lastGood)>2500)inhibit();};
  args.name="lease";
  if(esp_timer_create(&args,&watchdog)!=ESP_OK || esp_timer_start_periodic(watchdog,50000)!=ESP_OK)
    for(;;)delay(1000);
  store.begin("vx",false);
  if(!store.getBool("enrolled",false)){
    Serial.println("Unprovisioned: supply station JSON over local serial");
    for(;;){
      if(!Serial.available()){delay(100);continue;}
      DynamicJsonDocument d(6144);
      if(deserializeJson(d,Serial)||!d["station"].is<uint32_t>()||d["station"].as<uint32_t>()<2
        ||(d["link"]!="lan"&&d["link"]!="wifi")||d["token"].as<String>().length()!=64
        ||!decodeKey(d["pub"].as<String>())||!d["ca"].as<String>().startsWith("-----BEGIN CERTIFICATE-----"))continue;
      bool ok=store.putUInt("id",d["station"].as<uint32_t>());
      for(const char *k:{"link","token","pub","ca"})ok=ok&&store.putString(k,d[k].as<String>());
      if(d["link"]=="wifi")ok=ok&&store.putString("ssid",d["ssid"].as<String>())&&store.putString("pass",d["password"].as<String>());
      if(ok&&store.putBool("enrolled",true))ESP.restart();
    }
  }
  station=store.getUInt("id");linkType=store.getString("link");token=store.getString("token");ca=store.getString("ca");
  queued=store.getString("pending");
  if(!decodeKey(store.getString("pub"))||store.getUInt("floor",0)>VX_SEQUENCE)for(;;)delay(1000);
  if(store.getUInt("floor",0)<VX_SEQUENCE)store.putUInt("floor",VX_SEQUENCE);
  // Certificate validation needs a lower bound before a local time service is available.
  timeval tv={.tv_sec=VX_BUILD_TIME,.tv_usec=0};settimeofday(&tv,nullptr);
#if defined(VX_QEMU_TRANSPORT) || defined(VX_QEMU_TLS)
  retryAt=millis()-31000;
#else
  if(linkType=="lan")ETH.begin(1,-1,23,18,ETH_PHY_LAN8720,ETH_CLOCK_GPIO0_IN);
  else{WiFi.mode(WIFI_STA);WiFi.setAutoReconnect(true);WiFi.begin(store.getString("ssid").c_str(),store.getString("pass").c_str());}
#endif
}
void loop(){
  uint32_t now=millis();
  if(serialInput)while(Serial2.available())if(Serial2.read()==0)signalEdge(0);
  if(!armed||now-lastGood>2500||queued.length()){if(validProfile)inhibit();}
  else if(now-leaseAt>=delayMs){enabled=true;digitalWrite(gate,!activeLow);digitalWrite(lamp,led);}
  for(int i=0;i<2 && !queued.length();i++){
    uint16_t n=0;
    portENTER_CRITICAL(&mux);
    if(inputs[i].count && uint32_t(millis()-inputs[i].last)>=quietMs){n=inputs[i].count;inputs[i].count=0;}
    portEXIT_CRITICAL(&mux);
    if(!n)continue;
    int pulses=0;
    for(int j=0;j<3;j++)if(n==(i?bills[j]:counts[j]))pulses=counts[j];
    if(!pulses){if(quick){inhibit();leaseAt=millis();}continue;}
    inhibit();
    uint8_t id[16];esp_fill_random(id,sizeof(id));
    StaticJsonDocument<512> msg;msg["station"]=station;auto b=msg.createNestedObject("burst");
    b["event"]=hexOf(id,16);b["lease"]=lease;b["pulses"]=pulses;
    serializeJson(msg,queued);
    if(!store.putString("pending",queued))for(;;)delay(1000);
    armed=false;lastPoll=millis()-1000;
  }
  if(uint32_t(millis()-lastPoll)>=800){lastPoll=millis();poll();}
  delay(2);
}
