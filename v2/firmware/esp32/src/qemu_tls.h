// QEMU-only stream. The UART bridge relays ciphertext, never HTTP bodies or keys.
#include <mbedtls/ssl.h>
#include <mbedtls/ctr_drbg.h>
#include <mbedtls/entropy.h>
struct SecurePipe {
  mbedtls_ssl_context tls;
  mbedtls_ssl_config config;
  mbedtls_ctr_drbg_context drbg;
  mbedtls_entropy_context entropy;
  mbedtls_x509_crt trust;
  int length=-1;
  SecurePipe(){
    mbedtls_ssl_init(&tls);mbedtls_ssl_config_init(&config);
    mbedtls_ctr_drbg_init(&drbg);mbedtls_entropy_init(&entropy);mbedtls_x509_crt_init(&trust);
  }
  ~SecurePipe(){
    mbedtls_ssl_free(&tls);mbedtls_ssl_config_free(&config);
    mbedtls_ctr_drbg_free(&drbg);mbedtls_entropy_free(&entropy);mbedtls_x509_crt_free(&trust);
  }
  static int send(void*,const unsigned char *b,size_t n){
    Serial.printf("TLS_OUT %u\n",unsigned(n));
    return Serial.write(b,n);
  }
  static int recv(void*,unsigned char *b,size_t n){
    n=min(n,size_t(1024));
    Serial.printf("TLS_IN %u\n",unsigned(n));
    uint8_t size[2];
    if(Serial.readBytes(size,2)!=2)return -1;
    size_t k=size[0]+256*size[1];
    if(k>n)return -1;
    return Serial.readBytes(b,k);
  }
  int getSize(){return length;}
  size_t readBytes(uint8_t *b,size_t n){
    size_t done=0;
    while(done<n){
      int k=mbedtls_ssl_read(&tls,b+done,n-done);
      if(k<=0){Serial.printf("TLS_READ_FAIL %d\n",k);break;}
      done+=k;
    }
    return done;
  }
  bool open(const String &body){
    Serial.println("TLS_OPEN");
    if(mbedtls_ctr_drbg_seed(&drbg,mbedtls_entropy_func,&entropy,nullptr,0) ||
       mbedtls_x509_crt_parse(&trust,(const unsigned char*)ca.c_str(),ca.length()+1) ||
       mbedtls_ssl_config_defaults(&config,MBEDTLS_SSL_IS_CLIENT,MBEDTLS_SSL_TRANSPORT_STREAM,MBEDTLS_SSL_PRESET_DEFAULT))return false;
    mbedtls_ssl_conf_authmode(&config,MBEDTLS_SSL_VERIFY_REQUIRED);
    mbedtls_ssl_conf_ca_chain(&config,&trust,nullptr);
    mbedtls_ssl_conf_rng(&config,mbedtls_ctr_drbg_random,&drbg);
    if(mbedtls_ssl_setup(&tls,&config)||mbedtls_ssl_set_hostname(&tls,"10.15.0.1"))return false;
    mbedtls_ssl_set_bio(&tls,nullptr,send,recv,nullptr);
    int rc=mbedtls_ssl_handshake(&tls);
    if(rc||mbedtls_ssl_get_verify_result(&tls)){
      Serial.printf("TLS_FAILED %d %u\n",rc,mbedtls_ssl_get_verify_result(&tls));return false;
    }
    String req=body.length()?String("POST /api/v2/reader"):String("GET /api/v2/reader/image/")+String(station);
    req+=" HTTP/1.1\r\nHost: 10.15.0.1:8790\r\nConnection: close\r\nAuthorization: Bearer "+token+
      "\r\nContent-Type: application/json\r\nContent-Length: "+String(body.length())+"\r\n\r\n"+body;
    if(mbedtls_ssl_write(&tls,(const unsigned char*)req.c_str(),req.length())!=int(req.length()))return false;
    String line;
    for(int i=0;i<2048;i++){
      uint8_t c;
      if(!readBytes(&c,1))return false;
      if(c=='\r')continue;
      if(c!='\n'){line+=char(c);continue;}
      if(!line.length())return length>0;
      line.toLowerCase();
      if(line.startsWith("http/")&&!line.startsWith("http/1.1 200 ")){Serial.println(line);return false;}
      if(line.startsWith("content-length:"))length=line.substring(15).toInt();
      line="";
    }
    return false;
  }
};
bool request(const String &body,DynamicJsonDocument &out){
  SecurePipe pipe;
  if(!pipe.open(body)||pipe.getSize()>4096)return false;
  size_t len=pipe.getSize();
  std::unique_ptr<uint8_t[]> bytes(new uint8_t[len]);
  return pipe.readBytes(bytes.get(),len)==len&&!deserializeJson(out,(const uint8_t*)bytes.get(),len);
}
