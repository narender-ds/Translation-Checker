"use client";
import { PageHeader, Card, CardBody } from "@/components/ui";
import { PageTable } from "@/components/page-table";
import { useWebsite } from "@/lib/client";

export default function PagesPage() {
  const { current, loading } = useWebsite();
  return (
    <>
      <PageHeader title="Pages" description="Every discovered page in the reference language and its counterpart in each other language. Matches come from hreflang, sitemap alternates, language switchers and — only as a fallback — URL structure and content similarity. Uncertain matches can be corrected manually." />
      {current ? <PageTable website={current} variant="mapping" /> : !loading && <Card><CardBody className="text-sm text-slate-500">Add a website first.</CardBody></Card>}
    </>
  );
}
